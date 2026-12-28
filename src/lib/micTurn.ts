import { TurnAudioBuffer } from "./turnBuffer";
import { createSafeWebSocketConstructor } from "./safeWebSocket";
import { concatenatePcm, pcmToWav } from "./wav";

const SafeWebSocket = createSafeWebSocketConstructor();

type TurnCallbacks = {
  onTranscript: (text: string, final: boolean) => void;
  onEndTurn: () => void;
  onSocketFailure: (error: unknown) => void;
};

type AssemblyTurnMessage = {
  type?: string;
  transcript?: string;
  end_of_turn?: boolean;
};

export class MicTurns {
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private mute: GainNode | null = null;
  private readonly buffer = new TurnAudioBuffer(6400);
  private socket: WebSocket | null = null;
  private capturing = false;
  private submitting = false;
  private finishTimer: number | undefined;
  private callbacks: TurnCallbacks | null = null;
  private liveText = "";

  async attach(stream: MediaStream) {
    if (this.context) return;
    const context = new AudioContext();
    await context.audioWorklet.addModule("/pcm-worklet.js");
    const source = context.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(context, "pcm-worklet", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { inputSampleRate: context.sampleRate },
    });
    const mute = context.createGain();
    mute.gain.value = 0;
    worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => this.acceptFrame(event.data);
    source.connect(worklet);
    worklet.connect(mute);
    mute.connect(context.destination);
    this.context = context;
    this.source = source;
    this.worklet = worklet;
    this.mute = mute;
  }

  private acceptFrame(frame: ArrayBuffer) {
    if (this.submitting) return;
    this.buffer.accept(frame);
    if (this.socket?.readyState === SafeWebSocket.OPEN) this.flush();
  }

  private flush() {
    const socket = this.socket;
    if (!socket || socket.readyState !== SafeWebSocket.OPEN) return;
    const backlog = this.buffer.unsent();
    backlog.forEach((frame) => socket.send(frame));
    this.buffer.markSent(backlog.length);
  }

  prepare(token: string, callbacks: TurnCallbacks) {
    this.cancelSocket();
    this.callbacks = callbacks;
    this.liveText = "";
    this.submitting = false;
    window.clearTimeout(this.finishTimer);
    const url =
      "wss://streaming.us.assemblyai.com/v3/ws?token=" +
      encodeURIComponent(token) +
      "&sample_rate=16000&speech_model=assemblyai-stt-3-7-realtime-agent&mode=balanced";
    const socket = new SafeWebSocket(url);
    this.socket = socket;
    socket.binaryType = "arraybuffer";
    socket.onopen = () => this.flush();
    socket.onmessage = (event) => this.message(event);
    socket.onerror = (event) => this.callbacks?.onSocketFailure(event);
    socket.onclose = (event) => {
      if (!this.submitting && this.socket === socket && this.capturing) {
        this.callbacks?.onSocketFailure(new Error(`Live transcript socket closed with code ${event.code}.`));
      }
    };
  }

  private message(event: MessageEvent) {
    if (typeof event.data !== "string") return;
    let data: AssemblyTurnMessage;
    try {
      data = JSON.parse(event.data) as AssemblyTurnMessage;
    } catch {
      return;
    }
    if (data.type !== "Turn") return;
    const transcript = (data.transcript ?? "").trim();
    if (transcript) {
      this.liveText = transcript;
      this.callbacks?.onTranscript(transcript, data.end_of_turn === true);
    }
    if (data.end_of_turn === true && transcript) {
      this.callbacks?.onEndTurn();
    }
  }

  begin() {
    if (this.context?.state === "suspended") void this.context.resume();
    this.buffer.begin();
    this.capturing = true;
    this.flush();
  }

  finishAnswer() {
    if (this.submitting) return;
    const socket = this.socket;
    if (socket?.readyState === SafeWebSocket.OPEN) socket.send(JSON.stringify({ type: "ForceEndpoint" }));
    window.clearTimeout(this.finishTimer);
    this.finishTimer = window.setTimeout(() => this.callbacks?.onEndTurn(), 2000);
  }

  transcript() {
    return this.liveText;
  }

  isCapturing() {
    return this.capturing && !this.submitting;
  }

  submitTurn(): { audio: ArrayBuffer; liveText: string } {
    this.submitting = true;
    this.capturing = false;
    window.clearTimeout(this.finishTimer);
    const pcm = concatenatePcm(this.buffer.finish(), 30 * 16000);
    const audio = pcmToWav(pcm, 16000);
    this.terminate();
    return { audio, liveText: this.liveText };
  }

  cancel() {
    this.submitting = true;
    this.capturing = false;
    this.buffer.finish();
    window.clearTimeout(this.finishTimer);
    this.terminate();
  }

  private terminate() {
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    try {
      if (socket.readyState === SafeWebSocket.OPEN) socket.send(JSON.stringify({ type: "Terminate" }));
      socket.close();
    } catch {
      // Closing a socket that is already closing is harmless.
    }
  }

  private cancelSocket() {
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState <= SafeWebSocket.OPEN) {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }
  }

  async detach() {
    this.cancel();
    this.source?.disconnect();
    this.worklet?.disconnect();
    this.mute?.disconnect();
    this.source = null;
    this.worklet = null;
    this.mute = null;
    if (this.context && this.context.state !== "closed") await this.context.close().catch(() => undefined);
    this.context = null;
  }
}
