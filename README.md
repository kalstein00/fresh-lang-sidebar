# Fresh Call Hierarchy

Open a C or C++ source file with clangd running in Fresh. Put the cursor on
a function and run **Show Call Hierarchy** from the command palette
(`Ctrl+P`). Fresh opens a split showing who calls that function. Run the
command from another function to reuse the split, or press Esc or click
**[Close]** to dismiss it.

Load `call-hierarchy.ts` using **Load Plugin from Buffer** in Fresh. For
startup loading, put it in the Fresh config directory's `plugins/` folder.
