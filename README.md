# fresh-plugins

A collection of plugins for the Fresh editor.

## Open Fresh in Herdr

[Set up the `hfresh` command](fresh-setup-for-herdr/) to open your current
folder in Fresh from a Herdr terminal and show the Fresh icon in its tab.

## Plugins

- [Fresh Language Sidebar](#fresh-language-sidebar) adds Call Hierarchy and Outline views for navigating source code.

### Fresh Language Sidebar

#### Install

In Fresh, open the command palette (`Ctrl+P`) and run **Package: Install from URL**.
Enter the package URL:

```text
https://github.com/kalstein00/fresh-plugins#packages/fresh-lang-sidebar
```

For a local checkout, enter the absolute path to its `packages/fresh-lang-sidebar`
directory. Fresh loads the installed plugin on startup. On Windows with Fresh
0.5.10, installing from a local directory can show `Failed to read plugin` with
a `.staging` path after copying the package. Restart Fresh to activate it.
Use **Package: Packages** to manage the installation.

If you previously copied `fresh-lang-sidebar.ts` directly into Fresh's `plugins/`
directory, remove that copy and restart Fresh before installing the package.

#### Use

Open a C or C++ source file with clangd running in Fresh. Put the cursor on
a function and run **Show Call Hierarchy** from the command palette
(`Ctrl+P`) or the **Go** menu. Fresh opens **Language Sidebar** below the file explorer. Run the
command from another function to reuse the section. Press Esc to return
to the editor or click the section’s **×** to close it.

Use Up and Down to select a caller. Use Right and Left to expand or collapse
it, or click the arrow beside its name. A row marked **[recursive]** repeats
a function already on that branch. Other branches can still be expanded.

Press Enter on a selected function or click its name to jump to the call
site. When a row has several sites, choose a file and line number using the
arrow keys and Enter or click the location. The tree keeps its selection
and expanded branches while you read the source.

Click **Callers** or **Callees**, or focus the button with Tab and press
Enter, to switch direction. Each direction remembers its own selection and expanded branches.
A direction the server does not support shows a message, and you can still
switch back to a supported direction.

The native Fresh 0.5.10 terminal UI is the verified target for exact jumps.
Its built-in web client can keep the previous cursor position when revisiting
a file.

Run **Show Outline** from the command palette or **Go** menu to browse
the current file’s functions, types, and members in Language Sidebar.
Use Up and Down to select a symbol, and Right or Left to expand or
collapse its members. Press Enter or click the symbol to jump to its
declaration. The Outline updates when you switch source files.

Click the **Call Hierarchy** and **Outline** tabs to switch views.
From the command palette or **Go** menu, use **Focus Call Hierarchy**
to return to the existing tree and **Show Outline** to view the current
file. Switching tabs keeps your file and cursor in place. **Show Call
Hierarchy** starts a new tree from the function at the cursor.
