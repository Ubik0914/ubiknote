// Dataview, part two: reading a query.
//
// A ```dataview block holds a query in a small, fixed language:
//
//   TABLE title, status AS "State", priority
//   FROM "Projects" AND #work
//   WHERE status = "active" AND !archived
//   SORT priority ASC, file.name DESC
//   GROUP BY status
//   LIMIT 20
//
// It is parsed into a tree (`Query`) and nothing else: there is no eval, no
// JavaScript, and no function the language does not list. A query that does
// not parse is a `DataviewError` with the place it went wrong, for the view to
// show instead of a result.

import { type Value, parseDate } from "@/lib/dataview/metadata";

export class DataviewError extends Error {
  /** 1-based line and column in the query, when the error has a place. */
  readonly line?: number;
  readonly column?: number;
  constructor(message: string, source?: string, offset?: number) {
    super(message);
    this.name = "DataviewError";
    if (source !== undefined && offset !== undefined) {
      const before = source.slice(0, offset);
      const lines = before.split("\n");
      this.line = lines.length;
      this.column = lines[lines.length - 1].length + 1;
    }
  }
}

// ── tokens ───────────────────────────────────────────────────────────────────

type TokenKind = "ident" | "string" | "number" | "date" | "tag" | "op" | "eof";
type Token = { kind: TokenKind; text: string; value?: string | number; at: number };

const OPS = ["!=", "<>", ">=", "<=", "&&", "||", "=", ">", "<", "!", "(", ")", ",", ".", "&", "|", "-"];
const IDENT_START = /[\p{L}_]/u;
const IDENT_PART = /[\p{L}\p{N}_]/u;

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const at = i;
    if (ch === '"' || ch === "'") {
      let value = "";
      i++;
      while (i < src.length && src[i] !== ch) {
        if (src[i] === "\\" && i + 1 < src.length) {
          const next = src[i + 1];
          value += next === "n" ? "\n" : next;
          i += 2;
          continue;
        }
        if (src[i] === "\n") break;
        value += src[i++];
      }
      if (src[i] !== ch) throw new DataviewError("This text has no closing quote", src, at);
      i++;
      out.push({ kind: "string", text: src.slice(at, i), value, at });
      continue;
    }
    const date = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?/.exec(src.slice(i));
    if (date) {
      i += date[0].length;
      out.push({ kind: "date", text: date[0], value: date[0], at });
      continue;
    }
    const num = /^\d+(?:\.\d+)?/.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      out.push({ kind: "number", text: num[0], value: Number(num[0]), at });
      continue;
    }
    if (ch === "#") {
      const tag = /^#([\p{L}\p{N}_/-]+)/u.exec(src.slice(i));
      if (!tag) throw new DataviewError("A tag needs a name after #", src, at);
      i += tag[0].length;
      out.push({ kind: "tag", text: tag[0], value: tag[1], at });
      continue;
    }
    if (IDENT_START.test(ch)) {
      i++;
      // A hyphen joins an identifier (`due-date`) when a letter or digit
      // follows it; `a - b` with spaces stays three tokens.
      while (i < src.length && (IDENT_PART.test(src[i]) || (src[i] === "-" && IDENT_PART.test(src[i + 1] ?? "")))) i++;
      out.push({ kind: "ident", text: src.slice(at, i), at });
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      i += op.length;
      out.push({ kind: "op", text: op, at });
      continue;
    }
    throw new DataviewError(`"${ch}" can't be used here`, src, at);
  }
  out.push({ kind: "eof", text: "", at: src.length });
  return out;
}

// ── the tree ─────────────────────────────────────────────────────────────────

export type CompareOp = "=" | "!=" | ">" | "<" | ">=" | "<=" | "contains";

export type Expr =
  | { t: "lit"; value: Value }
  | { t: "field"; path: string[] }
  | { t: "not"; e: Expr }
  | { t: "and" | "or"; l: Expr; r: Expr }
  | { t: "cmp"; op: CompareOp; l: Expr; r: Expr }
  | { t: "call"; name: FunctionName; args: Expr[] };

export type Source =
  | { t: "folder"; path: string }
  | { t: "tag"; tag: string }
  | { t: "not"; s: Source }
  | { t: "and" | "or"; l: Source; r: Source };

export type TableField = { expr: Expr; label: string };

export type Clause =
  | { t: "where"; expr: Expr }
  | { t: "sort"; keys: { expr: Expr; desc: boolean }[] }
  | { t: "group"; expr: Expr; label: string }
  | { t: "limit"; count: number };

export type Query = {
  type: "TABLE" | "LIST" | "TASK";
  withoutId: boolean;
  /** TABLE's columns; LIST's one optional value. */
  fields: TableField[];
  from: Source | null;
  /** In the order written: each runs on what the one before it left. */
  clauses: Clause[];
};

export const FUNCTIONS = [
  "contains",
  "icontains",
  "startswith",
  "endswith",
  "lower",
  "upper",
  "length",
  "date",
  "default",
] as const;
export type FunctionName = (typeof FUNCTIONS)[number];

const CLAUSE_WORDS = new Set(["from", "where", "sort", "group", "limit", "flatten"]);
const RESERVED = new Set([...CLAUSE_WORDS, "and", "or", "not", "as", "asc", "desc", "ascending", "descending", "by", "without"]);

// ── the parser ───────────────────────────────────────────────────────────────

class Parser {
  private pos = 0;
  constructor(
    private readonly src: string,
    private readonly tokens: Token[],
  ) {}

  private peek(n = 0): Token {
    return this.tokens[Math.min(this.pos + n, this.tokens.length - 1)];
  }
  private next(): Token {
    return this.tokens[this.pos++] ?? this.tokens[this.tokens.length - 1];
  }
  private isWord(word: string, n = 0): boolean {
    const t = this.peek(n);
    return t.kind === "ident" && t.text.toLowerCase() === word;
  }
  private isOp(op: string): boolean {
    const t = this.peek();
    return t.kind === "op" && t.text === op;
  }
  private fail(message: string, token = this.peek()): never {
    throw new DataviewError(message, this.src, token.at);
  }
  private expectWord(word: string): void {
    if (!this.isWord(word)) this.fail(`Expected ${word.toUpperCase()} here`);
    this.pos++;
  }
  private atClauseStart(): boolean {
    const t = this.peek();
    return t.kind === "eof" || (t.kind === "ident" && CLAUSE_WORDS.has(t.text.toLowerCase()));
  }

  parse(): Query {
    const head = this.next();
    const type = head.kind === "ident" ? head.text.toUpperCase() : "";
    if (type !== "TABLE" && type !== "LIST" && type !== "TASK") {
      this.fail("A query starts with TABLE, LIST or TASK", head);
    }
    let withoutId = false;
    if (type !== "TASK" && this.isWord("without")) {
      this.pos++;
      this.expectWord("id");
      withoutId = true;
    }
    const fields: TableField[] = [];
    if (type === "TABLE" && !this.atClauseStart()) {
      do {
        if (fields.length > 0) this.pos++; // the comma
        fields.push(this.field());
      } while (this.isOp(","));
    } else if (type === "LIST" && !this.atClauseStart()) {
      fields.push(this.field());
    }

    let from: Source | null = null;
    const clauses: Clause[] = [];
    while (this.peek().kind !== "eof") {
      const t = this.peek();
      const word = t.kind === "ident" ? t.text.toLowerCase() : "";
      if (word === "from") {
        if (from || clauses.length > 0) this.fail("FROM comes once, right after the first line");
        this.pos++;
        from = this.source();
      } else if (word === "where") {
        this.pos++;
        clauses.push({ t: "where", expr: this.expr() });
      } else if (word === "sort") {
        this.pos++;
        const keys: { expr: Expr; desc: boolean }[] = [];
        do {
          if (keys.length > 0) this.pos++;
          const expr = this.expr();
          let desc = false;
          if (this.isWord("desc") || this.isWord("descending")) {
            desc = true;
            this.pos++;
          } else if (this.isWord("asc") || this.isWord("ascending")) {
            this.pos++;
          }
          keys.push({ expr, desc });
        } while (this.isOp(","));
        clauses.push({ t: "sort", keys });
      } else if (word === "group") {
        this.pos++;
        this.expectWord("by");
        const start = this.peek().at;
        const expr = this.expr();
        let label = this.src.slice(start, this.peek().at).trim();
        if (this.isWord("as")) {
          this.pos++;
          label = this.label();
        }
        clauses.push({ t: "group", expr, label });
      } else if (word === "limit") {
        this.pos++;
        const n = this.next();
        if (n.kind !== "number" || !Number.isInteger(n.value) || (n.value as number) < 0) {
          this.fail("LIMIT takes a whole number", n);
        }
        clauses.push({ t: "limit", count: n.value as number });
      } else if (word === "flatten") {
        this.fail("FLATTEN isn't supported in this beta");
      } else {
        this.fail(
          t.kind === "ident"
            ? `"${t.text}" isn't a clause here: use FROM, WHERE, SORT, GROUP BY or LIMIT`
            : `Unexpected "${t.text}"`,
        );
      }
    }
    return { type: type as Query["type"], withoutId, fields, from, clauses };
  }

  private label(): string {
    const t = this.next();
    if (t.kind === "string") return String(t.value);
    if (t.kind === "ident") return t.text;
    return this.fail("AS needs a name", t);
  }

  private field(): TableField {
    const start = this.peek().at;
    const expr = this.expr();
    let label = this.src.slice(start, this.peek().at).trim();
    if (this.isWord("as")) {
      this.pos++;
      label = this.label();
    }
    return { expr, label };
  }

  // FROM: folders ("Projects"), tags (#work), with and / or / - (not) and
  // parentheses.
  private source(): Source {
    let left = this.sourceAnd();
    while (this.isWord("or") || this.isOp("||") || this.isOp("|")) {
      this.pos++;
      left = { t: "or", l: left, r: this.sourceAnd() };
    }
    return left;
  }
  private sourceAnd(): Source {
    let left = this.sourceTerm();
    while (this.isWord("and") || this.isOp("&&") || this.isOp("&")) {
      this.pos++;
      left = { t: "and", l: left, r: this.sourceTerm() };
    }
    return left;
  }
  private sourceTerm(): Source {
    const t = this.peek();
    if (t.kind === "op" && (t.text === "-" || t.text === "!")) {
      this.pos++;
      return { t: "not", s: this.sourceTerm() };
    }
    if (this.isWord("not")) {
      this.pos++;
      return { t: "not", s: this.sourceTerm() };
    }
    if (this.isOp("(")) {
      this.pos++;
      const s = this.source();
      if (!this.isOp(")")) this.fail("Missing )");
      this.pos++;
      return s;
    }
    if (t.kind === "string") {
      this.pos++;
      return { t: "folder", path: String(t.value) };
    }
    if (t.kind === "tag") {
      this.pos++;
      return { t: "tag", tag: String(t.value) };
    }
    return this.fail('FROM takes a folder in quotes ("Projects") or a tag (#work)');
  }

  // Expressions, loosest first: or, and, not, a comparison, a value.
  expr(): Expr {
    let left = this.and();
    while (this.isWord("or") || this.isOp("||") || this.isOp("|")) {
      this.pos++;
      left = { t: "or", l: left, r: this.and() };
    }
    return left;
  }
  private and(): Expr {
    let left = this.not();
    while (this.isWord("and") || this.isOp("&&") || this.isOp("&")) {
      this.pos++;
      left = { t: "and", l: left, r: this.not() };
    }
    return left;
  }
  private not(): Expr {
    if (this.isOp("!") || this.isWord("not")) {
      this.pos++;
      return { t: "not", e: this.not() };
    }
    return this.compare();
  }
  private compare(): Expr {
    const left = this.value();
    const t = this.peek();
    if (t.kind === "op" && ["=", "!=", "<>", ">", "<", ">=", "<="].includes(t.text)) {
      this.pos++;
      const op = (t.text === "<>" ? "!=" : t.text) as CompareOp;
      return { t: "cmp", op, l: left, r: this.value() };
    }
    if (this.isWord("contains")) {
      this.pos++;
      return { t: "cmp", op: "contains", l: left, r: this.value() };
    }
    return left;
  }
  private value(): Expr {
    const t = this.next();
    switch (t.kind) {
      case "string":
        return { t: "lit", value: String(t.value) };
      case "number":
        return { t: "lit", value: t.value as number };
      case "date":
        return { t: "lit", value: parseDate(String(t.value)) ?? String(t.value) };
      case "tag":
        return { t: "lit", value: `#${t.value}` };
      case "op":
        if (t.text === "(") {
          const e = this.expr();
          if (!this.isOp(")")) this.fail("Missing )");
          this.pos++;
          return e;
        }
        if (t.text === "-" && this.peek().kind === "number") {
          return { t: "lit", value: -(this.next().value as number) };
        }
        return this.fail(t.text === ")" ? "There's a ) with no ( before it" : `Expected a value, found "${t.text}"`, t);
      case "ident": {
        const word = t.text.toLowerCase();
        if (word === "true" || word === "false") return { t: "lit", value: word === "true" };
        if (word === "null") return { t: "lit", value: null };
        if (this.isOp("(")) return this.call(t);
        if (RESERVED.has(word)) this.fail(`Expected a value, found ${t.text.toUpperCase()}`, t);
        const path = [t.text];
        while (this.isOp(".")) {
          this.pos++;
          const part = this.next();
          if (part.kind !== "ident" && part.kind !== "number") this.fail("Expected a field name after .", part);
          path.push(part.text);
        }
        return { t: "field", path };
      }
      default:
        return this.fail(t.kind === "eof" ? "The query ends where a value was expected" : `Unexpected "${t.text}"`, t);
    }
  }
  private call(nameToken: Token): Expr {
    const name = nameToken.text.toLowerCase();
    if (!(FUNCTIONS as readonly string[]).includes(name)) {
      this.fail(`There's no function "${nameToken.text}". Available: ${FUNCTIONS.join(", ")}`, nameToken);
    }
    this.pos++; // (
    const args: Expr[] = [];
    // date(today), date(2026-12-01): the argument is a word or a bare date.
    if (name === "date" && (this.peek().kind === "ident" || this.peek().kind === "date")) {
      const a = this.next();
      args.push({ t: "lit", value: a.kind === "date" ? String(a.value) : a.text.toLowerCase() });
    } else if (!this.isOp(")")) {
      do {
        if (args.length > 0) this.pos++;
        args.push(this.expr());
      } while (this.isOp(","));
    }
    if (!this.isOp(")")) this.fail(`Missing ) after ${name}(`);
    this.pos++;
    return { t: "call", name: name as FunctionName, args };
  }
}

/** Parse a query, or throw a `DataviewError` saying where it went wrong. */
export function parseQuery(source: string): Query {
  const text = source.replace(/\r\n?/g, "\n");
  if (text.trim() === "") throw new DataviewError("The query is empty. Start with TABLE, LIST or TASK.");
  return new Parser(text, tokenize(text)).parse();
}
