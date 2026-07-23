// SPDX-License-Identifier: MPL-2.0
(function (global, factory) {
  const core = global.ETQCore || (
    typeof require !== "undefined" ? require("./etq-core.js") : null
  );
  const api = factory(core);
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.ETQAudio = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (Core) {
  "use strict";

  if (!Core) {
    throw new Error("ETQCore must load before ETQAudio.");
  }

  const FIBRE_TRANSPOSE = Object.freeze([-7, 0, 7]);

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function midiToFrequency(midi, tuning) {
    return tuning * 2 ** ((midi - 69) / 12);
  }

  function audibleMidi(symbolicMidi) {
    let midi = symbolicMidi;
    while (midi < 36) {
      midi += 12;
    }
    while (midi > 96) {
      midi -= 12;
    }
    return midi;
  }

  function receiverState(models, mode, sequenceIndex, tuning) {
    if (mode === "303") {
      const event = models.etq303.events[sequenceIndex % 303];
      const label = event.siteLabel;
      const midi = clamp(
        audibleMidi(label.midi) + FIBRE_TRANSPOSE[event.fibre],
        28,
        103
      );
      return {
        sequenceIndex: event.sequenceIndex,
        site: event.site,
        fibre: event.fibre,
        midi,
        frequency: midiToFrequency(midi, tuning),
        degree: label.degree,
        pan: (event.fibre - 1) * 0.62,
        phaseSymbol: event.phaseSymbol,
        label
      };
    }

    const site = sequenceIndex % 101;
    const label = models.etq101.labels[site];
    const internalTriality = label.internalTriality ?? 1;
    const midi = audibleMidi(label.midi);
    return {
      sequenceIndex: site,
      site,
      fibre: null,
      midi,
      frequency: midiToFrequency(midi, tuning),
      degree: label.degree,
      pan: label.kind === "orbit" ? (internalTriality - 1) * 0.54 : 0,
      phaseSymbol: null,
      label
    };
  }

  class AudioReactiveEngine {
    constructor(models, callbacks) {
      this.models = models;
      this.onStep = callbacks?.onStep || function () {};
      this.onStatus = callbacks?.onStatus || function () {};
      this.context = null;
      this.analyser = null;
      this.frequencyData = null;
      this.timeData = null;
      this.sourceNodes = [];
      this.mediaElement = null;
      this.mediaStream = null;
      this.objectUrl = null;
      this.timer = 0;
      this.mode = "303";
      this.rate = 12;
      this.tuning = 432;
      this.sequenceIndex = 0;
      this.sourceKind = "none";
      this.generatedNodes = null;
    }

    async ensureContext() {
      if (!this.context) {
        const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AudioContextClass) {
          throw new Error("This browser does not expose the Web Audio API.");
        }
        this.context = new AudioContextClass();
      }
      if (this.context.state === "suspended") {
        await this.context.resume();
      }
      return this.context;
    }

    createAnalyser() {
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.76;
      analyser.minDecibels = -92;
      analyser.maxDecibels = -18;
      this.analyser = analyser;
      this.frequencyData = new Uint8Array(analyser.frequencyBinCount);
      this.timeData = new Uint8Array(analyser.fftSize);
      return analyser;
    }

    disconnectSources() {
      for (const node of this.sourceNodes) {
        try {
          node.disconnect();
        } catch (error) {
          void error;
        }
      }
      this.sourceNodes = [];
      if (this.analyser) {
        try {
          this.analyser.disconnect();
        } catch (error) {
          void error;
        }
      }
      this.analyser = null;
      this.frequencyData = null;
      this.timeData = null;
    }

    stop() {
      if (this.timer) {
        globalThis.clearTimeout(this.timer);
        this.timer = 0;
      }

      if (this.generatedNodes) {
        for (const oscillator of this.generatedNodes.oscillators) {
          try {
            oscillator.stop();
          } catch (error) {
            void error;
          }
        }
        this.generatedNodes = null;
      }

      if (this.mediaElement) {
        this.mediaElement.pause();
        this.mediaElement.removeAttribute("src");
        this.mediaElement.load();
        this.mediaElement = null;
      }

      if (this.mediaStream) {
        for (const track of this.mediaStream.getTracks()) {
          track.stop();
        }
        this.mediaStream = null;
      }

      if (this.objectUrl) {
        URL.revokeObjectURL(this.objectUrl);
        this.objectUrl = null;
      }

      this.disconnectSources();
      this.sourceKind = "none";
      this.onStatus("Audio idle");
    }

    setRate(rate) {
      this.rate = clamp(Number(rate) || 12, 2, 30);
    }

    setTuning(tuning) {
      this.tuning = clamp(Number(tuning) || 432, 400, 480);
    }

    async startGenerated(mode, options) {
      this.stop();
      await this.ensureContext();
      this.mode = mode === "101" ? "101" : "303";
      this.setRate(options?.rate);
      this.setTuning(options?.tuning);
      this.sequenceIndex = clamp(Number(options?.startStep) || 0, 0, this.mode === "303" ? 302 : 100);

      const analyser = this.createAnalyser();
      const filter = this.context.createBiquadFilter();
      const master = this.context.createGain();
      const panner = typeof this.context.createStereoPanner === "function"
        ? this.context.createStereoPanner()
        : null;
      const lead = this.context.createOscillator();
      const sub = this.context.createOscillator();
      const leadGain = this.context.createGain();
      const subGain = this.context.createGain();

      lead.type = "sawtooth";
      sub.type = "sine";
      leadGain.gain.value = 0.12;
      subGain.gain.value = 0.08;
      master.gain.value = 0.0001;
      filter.type = "lowpass";
      filter.Q.value = 3.5;

      lead.connect(leadGain);
      sub.connect(subGain);
      leadGain.connect(filter);
      subGain.connect(filter);
      if (panner) {
        filter.connect(panner);
        panner.connect(master);
      } else {
        filter.connect(master);
      }
      master.connect(analyser);
      analyser.connect(this.context.destination);

      lead.start();
      sub.start();
      this.sourceNodes = [lead, sub, leadGain, subGain, filter, master];
      if (panner) {
        this.sourceNodes.push(panner);
      }
      this.generatedNodes = {
        oscillators: [lead, sub],
        lead,
        sub,
        filter,
        master,
        panner
      };
      this.sourceKind = "generated";
      this.onStatus("Generated ETQ receiver active");

      const tick = () => {
        if (this.sourceKind !== "generated" || !this.generatedNodes) {
          return;
        }

        const state = receiverState(
          this.models,
          this.mode,
          this.sequenceIndex,
          this.tuning
        );
        const now = this.context.currentTime;
        const degreeUnit = (state.degree - 22) / 33;
        const nextGain = 0.055 + degreeUnit * 0.075;

        this.generatedNodes.lead.frequency.setTargetAtTime(state.frequency, now, 0.018);
        this.generatedNodes.sub.frequency.setTargetAtTime(state.frequency * 0.5, now, 0.026);
        this.generatedNodes.filter.frequency.setTargetAtTime(
          620 + degreeUnit * 3100,
          now,
          0.035
        );
        this.generatedNodes.master.gain.cancelScheduledValues(now);
        this.generatedNodes.master.gain.setValueAtTime(0.0001, now);
        this.generatedNodes.master.gain.exponentialRampToValueAtTime(nextGain, now + 0.012);
        this.generatedNodes.master.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.045, 0.62 / this.rate));
        if (this.generatedNodes.panner) {
          this.generatedNodes.panner.pan.setTargetAtTime(state.pan, now, 0.02);
        }

        this.onStep(state.sequenceIndex, state);
        this.sequenceIndex = (this.sequenceIndex + 1) % (this.mode === "303" ? 303 : 101);
        this.timer = globalThis.setTimeout(tick, 1000 / this.rate);
      };

      tick();
    }

    async startMicrophone() {
      this.stop();
      await this.ensureContext();
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone capture is unavailable in this browser.");
      }
      this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const source = this.context.createMediaStreamSource(this.mediaStream);
      const analyser = this.createAnalyser();
      source.connect(analyser);
      this.sourceNodes = [source];
      this.sourceKind = "microphone";
      this.onStatus("Microphone analysis active · no audio is uploaded");
    }

    async startFile(file) {
      if (!file) {
        throw new Error("Choose a local audio file first.");
      }
      this.stop();
      await this.ensureContext();
      const analyser = this.createAnalyser();
      this.objectUrl = URL.createObjectURL(file);
      this.mediaElement = new Audio(this.objectUrl);
      this.mediaElement.loop = true;
      this.mediaElement.preload = "auto";
      const source = this.context.createMediaElementSource(this.mediaElement);
      source.connect(analyser);
      analyser.connect(this.context.destination);
      this.sourceNodes = [source];
      this.sourceKind = "file";
      await this.mediaElement.play();
      this.onStatus("Local file reactive mode · " + file.name);
    }

    sample() {
      if (!this.analyser || !this.frequencyData || !this.timeData) {
        return {
          rms: 0,
          bass: 0,
          mid: 0,
          treble: 0,
          spectrum: new Uint8Array(96)
        };
      }

      this.analyser.getByteFrequencyData(this.frequencyData);
      this.analyser.getByteTimeDomainData(this.timeData);

      let sumSquares = 0;
      for (const value of this.timeData) {
        const centered = (value - 128) / 128;
        sumSquares += centered * centered;
      }
      const rms = Math.sqrt(sumSquares / this.timeData.length);

      const averageRange = (startRatio, endRatio) => {
        const start = Math.floor(this.frequencyData.length * startRatio);
        const end = Math.max(start + 1, Math.floor(this.frequencyData.length * endRatio));
        let total = 0;
        for (let index = start; index < end; index += 1) {
          total += this.frequencyData[index];
        }
        return total / (end - start) / 255;
      };

      return {
        rms,
        bass: averageRange(0, 0.055),
        mid: averageRange(0.055, 0.23),
        treble: averageRange(0.23, 0.58),
        spectrum: this.frequencyData.slice(0, 96)
      };
    }
  }

  return Object.freeze({
    FIBRE_TRANSPOSE,
    midiToFrequency,
    audibleMidi,
    receiverState,
    AudioReactiveEngine
  });
});
