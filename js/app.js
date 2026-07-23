// SPDX-License-Identifier: MPL-2.0
(function () {
  "use strict";

  const Core = globalThis.ETQCore;
  const AudioApi = globalThis.ETQAudio;
  const Visuals = globalThis.ETQVisuals;

  if (!Core || !AudioApi || !Visuals) {
    throw new Error("ETQ core, audio, and visual modules must load before the application.");
  }

  const byId = (id) => document.getElementById(id);
  const models = Core.buildModels();
  const state = {
    mode: "303",
    step: 101,
    maxSteps: 303,
    playing: false,
    playFrame: 0,
    playLastTime: 0,
    playAccumulator: 0,
    sensitivity: 1,
    audioSample: Visuals.ZERO_AUDIO,
    lastVisualUpdate: 0,
    lastSpectrumUpdate: 0,
    lastDetailUpdate: 0
  };

  const atlas = new Visuals.ThreeDAtlas(byId("atlasCanvas"), models);
  const spirograph = new Visuals.SpirographView(byId("spirograph"), models);
  const spectrum = new Visuals.SpectrumView(byId("spectrumCanvas"));
  const audio = new AudioApi.AudioReactiveEngine(models, {
    onStep: (sequenceIndex) => {
      if (audio.mode === state.mode) {
        stopTraversal();
        setStep(sequenceIndex, false);
      }
    },
    onStatus: (message) => {
      byId("audioStatus").textContent = message;
    }
  });

  function comma(value) {
    return Number(value).toLocaleString("en");
  }

  function unicodeNumber(value) {
    return String(value).replaceAll("-", "−");
  }

  function formatRoot(root) {
    return "(" + root.map(unicodeNumber).join(", ") + ")";
  }

  function basisDescription(label) {
    if (label.kind === "fixed") {
      return "fixed singlet " + (label.fixedIndex + 1) + " · no internal triality";
    }
    return (
      "orbit " + (label.orbitIndex + 1) + "/33" +
      " · internal " + label.internalLane +
      " (q=" + label.internalTriality + ")"
    );
  }

  function currentDescriptor() {
    if (state.mode === "303") {
      const closed = state.step === 303;
      const eventIndex = state.step % 303;
      const event = models.etq303.events[eventIndex];
      const label = event.siteLabel;
      return {
        closed,
        sequence: closed ? "303 / 303" : event.sequenceIndex + " / 302",
        address: "(site " + event.site + ", fibre " + event.fibre + ")",
        tensorIndex: String(event.tensorIndex),
        basis: basisDescription(label),
        phase: closed
          ? "accumulated 1 · exact closure"
          : "next " + event.phaseSymbol + " · accumulated " + event.accumulatedSymbolBefore,
        degree: label.degree + " base · " + label.liftedDegree + " lifted",
        root: formatRoot(label.rootDoubled),
        event,
        label
      };
    }

    const closed = state.step === 101;
    const site = state.step % 101;
    const label = models.etq101.labels[site];
    return {
      closed,
      sequence: closed ? "101 / 101" : site + " / 100",
      address: "(site " + site + ")",
      tensorIndex: "not applicable",
      basis: basisDescription(label),
      phase: "no external-fibre phase in this view",
      degree: label.degree + " base",
      root: formatRoot(label.rootDoubled),
      event: null,
      label
    };
  }

  function updateInspector() {
    const descriptor = currentDescriptor();
    byId("sequenceDetail").textContent = descriptor.sequence;
    byId("addressDetail").textContent = descriptor.address;
    byId("tensorDetail").textContent = descriptor.tensorIndex;
    byId("basisDetail").textContent = descriptor.basis;
    byId("phaseDetail").textContent = descriptor.phase;
    byId("degreeDetail").textContent = descriptor.degree;
    byId("rootDetail").textContent = descriptor.root;
    byId("closureStatus").textContent = descriptor.closed
      ? (state.mode === "303" ? "exact closure" : "selector closure")
      : "open orbit";
    byId("closureStatus").classList.toggle("is-closed", descriptor.closed);
  }

  function updateStepControls() {
    byId("sequenceStep").max = String(state.maxSteps);
    byId("sequenceStep").value = String(state.step);
    byId("sequenceStepValue").textContent = state.step + " / " + state.maxSteps;
    atlas.setStep(state.step);
    spirograph.setStep(state.step);
    spirograph.render();
    updateInspector();
  }

  function setStep(nextStep, stopPlayback) {
    if (stopPlayback !== false) {
      stopTraversal();
    }
    state.step = clampStep(nextStep);
    updateStepControls();
  }

  function clampStep(value) {
    return Math.max(0, Math.min(state.maxSteps, Math.round(Number(value) || 0)));
  }

  function updateModeCopy() {
    const mode303 = state.mode === "303";
    byId("activeModelTitle").textContent = mode303
      ? "ETQ-303 · exact CRT event orbit"
      : "ETQ-101 · preserved selected-root basis";
    byId("activeModelSummary").textContent = mode303
      ? "A root-indexed tensor basis over 101 preserved labels. The external fibre is independent of internal triality."
      : "Two triality-fixed singlets and 33 complete embedded-D4 triality orbits form 101 selected E8-root labels.";
    byId("modelDescription").textContent = mode303
      ? "Exact 303-state tensor extension with CRT event order and Gaussian-unit phase labels."
      : "Preserved 101-label selected-root model with exact graph fixtures and internal triality metadata.";
    byId("traversalNote").textContent = mode303
      ? "In 303 mode, steps 101 and 202 restore the base-site index but not the external fibre. Step 303 restores both."
      : "In 101 mode, the display cycle visits every preserved selector label once. Internal triality remains metadata, not an external fibre.";
    byId("stateMetric").textContent = mode303 ? "303" : "101";
    byId("stateMetricDetail").textContent = mode303
      ? "101 × 3 tensor basis"
      : "2 + 33(3) selected basis";
    byId("edgeMetric").textContent = comma(mode303 ? 5364 : 1687);
    byId("edgeMetricDetail").textContent = mode303 ? "G₁₀₁ □ C₃" : "selected-root graph G₁₀₁";
    byId("closureMetric").textContent = mode303 ? "303" : "101";
    byId("closureMetricDetail").textContent = mode303
      ? "gcd(101, 3) = 1"
      : "selector-order display cycle";
    byId("spiroTitle").textContent = mode303
      ? "ETQ-303 CRT spirograph"
      : "ETQ-101 selector rosette";
    byId("spiroBadge").textContent = mode303 ? "101 ⊗ 3" : "2 + 33(3)";
    byId("atlasLegendMeaning").textContent = mode303
      ? "colour = external fibre"
      : "colour = internal triality; bone = fixed";
    byId("spirographTitle").textContent = mode303
      ? "ETQ-303 Chinese-remainder spirograph"
      : "ETQ-101 selector-order rosette";
    byId("spirographDescription").textContent = mode303
      ? "The 101-site selector order and independent three-state external fibre visit all 303 state pairs before exact closure."
      : "The 101 preserved root labels follow selector order, with internal three-cycle membership shown as a display offset.";

    const legendText = mode303
      ? [
          "fibre 0 · −i",
          "fibre 1 · −1",
          "fibre 2 · −i"
        ]
      : [
          "internal q=0 · low lane",
          "internal q=1 · mid lane",
          "internal q=2 · high lane"
        ];
    ["spiroLegend0", "spiroLegend1", "spiroLegend2"].forEach((id, index) => {
      byId(id).lastChild.textContent = legendText[index];
    });
  }

  function setMode(mode) {
    stopTraversal();
    if (audio.sourceKind === "generated") {
      audio.stop();
      syncAudioButtons();
    }
    state.mode = mode === "101" ? "101" : "303";
    state.maxSteps = state.mode === "101" ? 101 : 303;
    state.step = Math.min(state.step, state.maxSteps);
    atlas.setMode(state.mode);
    spirograph.setMode(state.mode);
    updateModeCopy();
    updateStepControls();
  }

  function stopTraversal() {
    if (state.playFrame) {
      cancelAnimationFrame(state.playFrame);
      state.playFrame = 0;
    }
    state.playing = false;
    state.playLastTime = 0;
    state.playAccumulator = 0;
    const button = byId("playTraversal");
    button.setAttribute("aria-pressed", "false");
    button.querySelector("span").textContent = state.step === state.maxSteps
      ? "Replay traversal"
      : "Play to closure";
  }

  function traversalFrame(timestamp) {
    if (!state.playLastTime) {
      state.playLastTime = timestamp;
    }
    state.playAccumulator += timestamp - state.playLastTime;
    state.playLastTime = timestamp;
    const millisecondsPerStep = state.mode === "303" ? 34 : 55;

    while (
      state.playAccumulator >= millisecondsPerStep &&
      state.step < state.maxSteps
    ) {
      state.step += 1;
      state.playAccumulator -= millisecondsPerStep;
    }
    updateStepControls();

    if (state.step >= state.maxSteps) {
      stopTraversal();
      return;
    }
    state.playFrame = requestAnimationFrame(traversalFrame);
  }

  function toggleTraversal() {
    if (state.playing) {
      stopTraversal();
      return;
    }
    if (state.step >= state.maxSteps) {
      state.step = 0;
      updateStepControls();
    }
    state.playing = true;
    const button = byId("playTraversal");
    button.setAttribute("aria-pressed", "true");
    button.querySelector("span").textContent = "Pause";
    state.playFrame = requestAnimationFrame(traversalFrame);
  }

  function syncAudioButtons() {
    const active = audio.sourceKind !== "none";
    byId("startAudio").disabled = active;
    byId("stopAudio").disabled = !active;
  }

  async function startAudio() {
    stopTraversal();
    const startButton = byId("startAudio");
    startButton.disabled = true;
    byId("audioStatus").textContent = "Starting local audio…";

    try {
      const source = byId("audioSource").value;
      const options = {
        rate: Number(byId("audioRate").value),
        tuning: Number(byId("audioTuning").value),
        startStep: state.step % state.maxSteps
      };
      if (source === "generated") {
        await audio.startGenerated(state.mode, options);
      } else if (source === "microphone") {
        await audio.startMicrophone();
      } else {
        await audio.startFile(byId("audioFile").files[0]);
      }
    } catch (error) {
      audio.stop();
      byId("audioStatus").textContent = "Audio could not start: " + error.message;
    }
    syncAudioButtons();
  }

  function stopAudio() {
    audio.stop();
    state.audioSample = Visuals.ZERO_AUDIO;
    spirograph.setAudio(state.audioSample, state.sensitivity);
    spirograph.render();
    syncAudioButtons();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function download3DSnapshot() {
    byId("atlasCanvas").toBlob((blob) => {
      if (blob) {
        downloadBlob(blob, "etq-" + state.mode + "-3d-projection.png");
      }
    }, "image/png");
  }

  function currentStateDocument() {
    const descriptor = currentDescriptor();
    const projection = byId("projectionMode").value;
    return {
      application: "ETQ Visual Lab",
      version: Core.VERSION,
      configuration: state.mode === "303"
        ? models.etq303.profile
        : models.etq101.profile,
      appliedSteps: state.step,
      closure: descriptor.closed,
      address: descriptor.event
        ? {
            sequenceIndex: descriptor.event.sequenceIndex,
            site: descriptor.event.site,
            fibre: descriptor.event.fibre,
            tensorIndex: descriptor.event.tensorIndex
          }
        : { site: state.step % 101 },
      site: {
        index: descriptor.label.index,
        kind: descriptor.label.kind,
        fixedIndex: descriptor.label.fixedIndex,
        orbitIndex: descriptor.label.orbitIndex,
        internalTriality: descriptor.label.internalTriality,
        internalLane: descriptor.label.internalLane,
        doubledRoot: descriptor.label.rootDoubled,
        degree: descriptor.label.degree,
        liftedDegree: state.mode === "303" ? descriptor.label.liftedDegree : null,
        degreePotentialNumerator: descriptor.label.degreePotentialNumerator,
        degreePotentialDenominator: Core.INVARIANTS.degreePotentialScale,
        symbolicMidi: descriptor.label.midi
      },
      phase: descriptor.event
        ? {
            nextExponent: descriptor.event.phaseExponent,
            nextSymbol: descriptor.event.phaseSymbol,
            accumulatedBefore: descriptor.event.accumulatedSymbolBefore
          }
        : null,
      receiver: {
        projection,
        degreeImprint: Number(byId("degreeImprint").value) / 100,
        graphEdgesVisible: byId("showEdges").checked,
        claimBoundary: "Projection, geometry, colour, motion, and audio are authored receivers and are not canonical ETQ geometry or acoustics."
      }
    };
  }

  function downloadCurrentState() {
    const content = Core.canonicalJson(currentStateDocument()) + "\n";
    downloadBlob(
      new Blob([content], { type: "application/json" }),
      "etq-" + state.mode + "-state-" + state.step + ".json"
    );
  }

  function updateProjection() {
    const value = byId("projectionMode").value;
    atlas.setProjection(value);
    const labels = {
      golden: "golden frame",
      triality: "triality frame",
      cartan: "Cartan frame"
    };
    byId("projectionBadge").textContent = labels[value];
  }

  function updateAudioControls() {
    const fileMode = byId("audioSource").value === "file";
    byId("audioFileLabel").hidden = !fileMode;
  }

  function animationFrame(timestamp) {
    state.audioSample = audio.sample();
    state.sensitivity = Number(byId("audioSensitivity").value) / 100;
    atlas.setAudio(state.audioSample, state.sensitivity);
    spirograph.setAudio(state.audioSample, state.sensitivity);

    if (timestamp - state.lastVisualUpdate > 32) {
      atlas.render(timestamp);
      if (audio.sourceKind !== "none") {
        spirograph.render();
      }
      state.lastVisualUpdate = timestamp;
    }

    if (timestamp - state.lastSpectrumUpdate > 45) {
      spectrum.render(state.audioSample, state.sensitivity);
      state.lastSpectrumUpdate = timestamp;
    }
    if (timestamp - state.lastDetailUpdate > 120) {
      byId("audioLevel").textContent =
        "RMS " + state.audioSample.rms.toFixed(3) +
        " · B " + state.audioSample.bass.toFixed(2) +
        " · M " + state.audioSample.mid.toFixed(2) +
        " · T " + state.audioSample.treble.toFixed(2);
      state.lastDetailUpdate = timestamp;
    }
    requestAnimationFrame(animationFrame);
  }

  document.querySelectorAll("input[name='modelMode']").forEach((input) => {
    input.addEventListener("change", () => {
      if (input.checked) {
        setMode(input.value);
      }
    });
  });

  byId("playTraversal").addEventListener("click", toggleTraversal);
  byId("stepBackward").addEventListener("click", () => setStep(state.step - 1));
  byId("stepForward").addEventListener("click", () => setStep(state.step + 1));
  byId("sequenceStep").addEventListener("input", (event) => {
    setStep(event.target.value);
  });
  byId("projectionMode").addEventListener("change", updateProjection);
  byId("degreeImprint").addEventListener("input", (event) => {
    const value = Number(event.target.value);
    byId("degreeImprintValue").textContent = value + "%";
    spirograph.setImprint(value / 100);
    spirograph.render();
  });
  byId("showEdges").addEventListener("change", (event) => {
    atlas.setEdges(event.target.checked);
  });
  byId("autoRotate").addEventListener("change", (event) => {
    atlas.setAutoRotate(event.target.checked);
  });
  byId("audioSource").addEventListener("change", updateAudioControls);
  byId("startAudio").addEventListener("click", startAudio);
  byId("stopAudio").addEventListener("click", stopAudio);
  byId("audioSensitivity").addEventListener("input", (event) => {
    byId("audioSensitivityValue").textContent =
      (Number(event.target.value) / 100).toFixed(2).replace(/0$/, "") + "×";
  });
  byId("audioRate").addEventListener("input", (event) => {
    const rate = Number(event.target.value);
    byId("audioRateValue").textContent = String(rate);
    audio.setRate(rate);
  });
  byId("audioTuning").addEventListener("change", (event) => {
    audio.setTuning(event.target.value);
  });
  byId("download3D").addEventListener("click", download3DSnapshot);
  byId("downloadState").addEventListener("click", downloadCurrentState);

  document.addEventListener("keydown", (event) => {
    const tagName = document.activeElement?.tagName || "";
    if (
      event.code === "Space" &&
      !/INPUT|SELECT|TEXTAREA|BUTTON/.test(tagName)
    ) {
      event.preventDefault();
      toggleTraversal();
    }
  });

  byId("autoRotate").checked = atlas.autoRotate;
  updateModeCopy();
  updateStepControls();
  updateProjection();
  updateAudioControls();
  syncAudioButtons();
  requestAnimationFrame(animationFrame);
})();
