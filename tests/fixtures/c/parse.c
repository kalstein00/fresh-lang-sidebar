int tokenize(void) { return 1; }
int parse(void) { return tokenize(); }
int orphan(void) { return 0; }

// The empty line above is used to exercise a cursor without a symbol.
