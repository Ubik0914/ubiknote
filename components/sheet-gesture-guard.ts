/**
 * Whether a touch began on something that is being operated — a slider, a
 * switch, a field, a picker — rather than on the sheet around it.
 *
 * A bottom sheet closes when it is pulled down from the top of its content.
 * A finger working a control inside it (dragging a slider, flicking a switch,
 * scrolling a picker) moves down as often as not, and the sheet used to read
 * that as the close gesture and go. A swipe that starts on a control belongs
 * to the control; the sheet only answers one that starts on itself.
 *
 * `[data-no-sheet-drag]` marks anything else that needs the same — a custom
 * control the roles below do not describe.
 */
const CONTROLS = [
  "input",
  "textarea",
  "select",
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[role="slider"]',
  '[role="switch"]',
  '[role="spinbutton"]',
  '[role="combobox"]',
  '[role="listbox"]',
  '[role="radiogroup"]',
  '[role="tablist"]',
  "[data-no-sheet-drag]",
].join(",");

export function startsOnControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(CONTROLS) !== null;
}
