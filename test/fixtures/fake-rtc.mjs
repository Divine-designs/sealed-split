// Deterministic WebRTC API double: no ICE, DTLS, encryption or real sockets.
// Used to test our state machine with the actual WASM computation workers.
let next = 1;
const peers = new Map();
class Channel {
  constructor(owner) { this.owner = owner; this.readyState = 'connecting'; this.bufferedAmount = 0; }
  send(data) {
    if (this.readyState !== 'open') throw new Error('Not open');
    let copy = typeof data === 'string' ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    const target = this.owner.remote.channel;
    copy = this.owner.transform?.(copy) ?? copy;
    queueMicrotask(() => { if (target.readyState === 'open') target.onmessage?.({ data: copy }); });
  }
}
export class FakeRTC {
  static instances = [];
  static async generateCertificate() {
    const hex = (next++).toString(16).padStart(64, '0').match(/../g).join(':');
    return { getFingerprints: () => [{ algorithm: 'sha-256', value: hex }] };
  }
  constructor(config) {
    this.id = next++; peers.set(this.id, this); FakeRTC.instances.push(this);
    this.config=config; this.cert = config.certificates[0]; this.iceGatheringState = 'complete'; this.connectionState = 'new';
  }
  createDataChannel(label, opts) {
    if (label !== 'private-tapeout-v1' || opts.negotiated !== true || opts.id !== 0 || !opts.ordered) throw new Error('Unexpected channel setup');
    return (this.channel = new Channel(this));
  }
  description(type) {
    return { type, sdp: `v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 ${this.cert.getFingerprints()[0].value}\r\na=x-test-peer:${this.id}\r\n` };
  }
  async createOffer() { return this.description('offer'); }
  async createAnswer() { return this.description('answer'); }
  async setLocalDescription(value) { this.localDescription = value; }
  async setRemoteDescription(value) {
    this.remote = peers.get(Number(/a=x-test-peer:(\d+)/.exec(value.sdp)?.[1]));
    if (!this.remote) throw new Error('Unknown fake peer');
    if (value.type === 'answer') {
      this.remote.remote = this;
      for (const peer of [this, this.remote]) { peer.connectionState = 'connected'; peer.channel.readyState = 'open'; }
      queueMicrotask(() => {this.onconnectionstatechange?.();this.remote.onconnectionstatechange?.(); this.channel.onopen?.(); this.remote.channel.onopen?.(); });
    }
  }
  setConnectionState(value) {this.connectionState=value;this.onconnectionstatechange?.();}
  close() {
    if (this.connectionState === 'closed') return;
    this.connectionState = 'closed'; this.channel.readyState = 'closed';
    queueMicrotask(() => { this.channel.onclose?.(); this.onconnectionstatechange?.(); });
    if (this.remote && this.remote.connectionState !== 'closed') {
      const peer = this.remote; peer.connectionState = 'disconnected'; peer.channel.readyState = 'closed';
      queueMicrotask(() => { peer.channel.onclose?.(); peer.onconnectionstatechange?.(); });
    }
  }
  addEventListener() {}
  removeEventListener() {}
}
