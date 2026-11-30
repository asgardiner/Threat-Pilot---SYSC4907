# Screen-reader test: accessible list view (D3, NFR 2)

One manual pass of the diagram **list view** with a real screen reader. Automated tests prove the wiring (focus, ARIA attributes, store updates); only a screen reader shows what a person actually hears. Record the result in the PR.

## Setup

Pick one combination and note it in the results table.

| OS | Screen reader | Browser |
|----|---------------|---------|
| Windows | NVDA (free) | Firefox or Chrome |
| macOS | VoiceOver (<kbd>Cmd</kbd>+<kbd>F5</kbd>) | Safari |

`npm run dev`, open a fresh tab, start the screen reader. Use the keyboard only. Do not touch the mouse.

## Keys in the list view

| Key | Does |
|-----|------|
| <kbd>Tab</kbd> | Into / out of the tree (one tab stop) |
| <kbd>↑</kbd> <kbd>↓</kbd> | Previous / next visible item. Selection follows focus |
| <kbd>→</kbd> / <kbd>←</kbd> | Expand a group, or step into it / collapse, or step to the parent |
| <kbd>Home</kbd> / <kbd>End</kbd> | First / last visible item |
| <kbd>Enter</kbd> / <kbd>Space</kbd> | Expand / collapse a group heading |
| <kbd>Delete</kbd> / <kbd>Backspace</kbd> | Delete the focused item (a boundary member is only removed from that boundary) |
| <kbd>F2</kbd> | Rename the focused item |
| <kbd>Esc</kbd> | Cancel an open form |

## Script

| # | Step | Expected (what should be heard / happen) | Pass? | Notes |
|---|------|------------------------------------------|-------|-------|
| 1 | <kbd>Tab</kbd> to **Skip to diagram**, <kbd>Enter</kbd>, <kbd>Tab</kbd> | The **List view** button is announced as a toggle button, not pressed | | |
| 2 | <kbd>Enter</kbd> on **List view** | "List view shown…" is announced. Button now reads as pressed. Canvas is no longer reachable | | |
| 3 | <kbd>Tab</kbd> through the actions | Seven buttons, each with a clear name ("Add process" … "Delete selected") | | |
| 4 | **Add process**, then **Add data store** | Each announces "Added Process 1." / "Added Data store 1." Focus stays on the button | | |
| 5 | <kbd>Tab</kbd> past the buttons into the tree | Announced as a tree, "Diagram structure", with the selected item (the data store) | | |
| 6 | <kbd>↑</kbd> <kbd>↓</kbd> through it | Each item: its name, "level 2", position ("1 of 2"), selected. Headings say "expanded" with their count | | |
| 7 | On a heading, <kbd>←</kbd> then <kbd>→</kbd> | "collapsed" then "expanded" | | |
| 8 | **Add data flow** | Focus moves into the form; the form is announced by name ("New data flow"). **From** and **To** are labelled | | |
| 9 | Choose the ends, <kbd>Enter</kbd> on **Create data flow** | "Added data flow Flow 1 from … to …." Focus returns to **Add data flow** | | |
| 10 | <kbd>Tab</kbd> into the tree, go to the new flow | Read as "Flow 1: Process 1 to Data store 1" | | |
| 11 | Press <kbd>Delete</kbd> on an element that has a flow | "Deleted …. Also deleted 1 data flow." Focus lands on a neighbouring item, **not** on the page body | | |
| 12 | <kbd>F2</kbd> on an element, type a name, <kbd>Enter</kbd> | "Renamed to …." Focus is back in the tree on the renamed item | | |
| 13 | **Add data flow** with fewer than two elements | "A data flow needs two elements. Add another element first." No form opens | | |
| 14 | Press **List view** again | "Canvas view shown." Canvas is reachable again and shows the same elements | | |

## Things to watch for (the risky bits)

- **Focus/forms mode.** NVDA and JAWS switch between browse mode and focus mode. Do the arrow keys move through the tree in step 6, or does the reader take them for its own navigation? If they do not work, note it. That is the finding the spike exists to produce.
- **Names.** Does an item read as its own label only, or does a heading also read all of its children?
- **Silence.** Any step where an action happens and nothing is announced.
- **Lost focus.** Any step where focus drops to the top of the page (steps 9, 11, 12 especially).

## Result

| Date | Tester | Screen reader + version | Browser | Steps that failed | Notes |
|------|--------|-------------------------|---------|-------------------|-------|
| | | | | | |