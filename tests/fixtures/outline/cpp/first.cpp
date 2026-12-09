namespace Wire {
struct Frame {
    int header;
    int read() const { return header; }
};
}

int read_frame(Wire::Frame frame) {
    return frame.read();
}
