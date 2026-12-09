void target(void);
void single(void) {
    target();
}
void triple(void) {
    target();
    target();
    target();
}
void outer(void) {
    triple();
}
