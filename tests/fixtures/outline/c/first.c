struct Packet {
    int header;
    struct {
        int payload;
    } body;
};

int read_packet(struct Packet packet) {
    return packet.body.payload;
}
