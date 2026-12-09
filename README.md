# Fresh Language Sidebar

Open a C or C++ source file with clangd running in Fresh. Put the cursor on
a function and run **Show Call Hierarchy** from the command palette
(`Ctrl+P`) or the **Go** menu. Fresh opens a split showing who calls that function. Run the
command from another function to reuse the split, or press Esc or click
**[Close]** to dismiss it.

Load `fresh-lang-sidebar.ts` using **Load Plugin from Buffer** in Fresh. For
startup loading, put it in the Fresh config directory's `plugins/` folder.

Use Up and Down to select a caller. Use Right and Left to expand or collapse
it, or click the arrow beside its name. A row marked **[recursive]** repeats
a function already on that branch. Other branches can still be expanded.

Press Enter on a selected function or click its name to jump to the call
site. When a row has several sites, choose a file and line number using the
arrow keys and Enter or click the location. The tree keeps its selection
and expanded branches while you read the source.

Press Tab or click **Callers** or **Callees** in the panel to switch
direction. Each direction remembers its own selection and expanded branches.
A direction the server does not support shows a message, and you can still
switch back to a supported direction.

The native Fresh 0.5.10 terminal UI is the verified target for exact jumps.
Its built-in web client can keep the previous cursor position when revisiting
a file.
