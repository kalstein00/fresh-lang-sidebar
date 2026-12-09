void b(void);
void a(void) { b(); }
void c(void) { a(); }
void b(void) { a(); c(); }
