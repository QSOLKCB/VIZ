// SPDX-License-Identifier: MPL-2.0
(function (global, factory) {
  const core = global.ETQCore || (
    typeof require !== "undefined" ? require("./etq-core.js") : null
  );
  const api = factory(core);
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.ETQVisuals = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (Core) {
  "use strict";

  if (!Core) {
    throw new Error("ETQCore must load before ETQVisuals.");
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ZERO_AUDIO = Object.freeze({
    rms: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    spectrum: new Uint8Array(96)
  });

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function createSvgElement(name, attributes) {
    const element = document.createElementNS(SVG_NS, name);
    Object.entries(attributes || {}).forEach(([key, value]) => {
      element.setAttribute(key, String(value));
    });
    return element;
  }

  function cssColor(element, property, fallback) {
    const value = getComputedStyle(element).getPropertyValue(property).trim();
    return value || fallback;
  }

  class ThreeDAtlas {
    constructor(canvas, models) {
      this.canvas = canvas;
      this.context = canvas.getContext("2d");
      this.models = models;
      this.mode = "303";
      this.projectionName = "golden";
      this.projection = Core.projectSelected3D(models.etq101, this.projectionName);
      this.step = 101;
      this.showEdges = true;
      this.autoRotate = !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      this.yaw = -0.62;
      this.pitch = 0.46;
      this.zoom = 1;
      this.audio = ZERO_AUDIO;
      this.sensitivity = 1;
      this.lastTimestamp = 0;
      this.drag = null;
      this.width = 640;
      this.height = 520;
      this.dpr = 1;
      this.screenPoints = [];
      this.bindInteraction();
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
      this.resize();
    }

    bindInteraction() {
      this.canvas.addEventListener("pointerdown", (event) => {
        this.drag = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          yaw: this.yaw,
          pitch: this.pitch
        };
        this.canvas.setPointerCapture(event.pointerId);
      });

      this.canvas.addEventListener("pointermove", (event) => {
        if (!this.drag || this.drag.pointerId !== event.pointerId) {
          return;
        }
        this.yaw = this.drag.yaw + (event.clientX - this.drag.x) * 0.008;
        this.pitch = clamp(
          this.drag.pitch + (event.clientY - this.drag.y) * 0.008,
          -1.35,
          1.35
        );
      });

      const release = (event) => {
        if (this.drag?.pointerId === event.pointerId) {
          this.drag = null;
        }
      };
      this.canvas.addEventListener("pointerup", release);
      this.canvas.addEventListener("pointercancel", release);

      this.canvas.addEventListener("wheel", (event) => {
        event.preventDefault();
        this.zoom = clamp(this.zoom * Math.exp(-event.deltaY * 0.001), 0.62, 2.2);
      }, { passive: false });
    }

    resize() {
      const bounds = this.canvas.getBoundingClientRect();
      this.width = Math.max(320, Math.round(bounds.width || 640));
      this.height = Math.max(320, Math.round(bounds.height || 520));
      this.dpr = clamp(globalThis.devicePixelRatio || 1, 1, 2);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.context.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.render(globalThis.performance?.now() || 0);
    }

    setMode(mode) {
      this.mode = mode === "101" ? "101" : "303";
    }

    setProjection(name) {
      this.projectionName = name;
      this.projection = Core.projectSelected3D(this.models.etq101, name);
    }

    setStep(step) {
      this.step = Number(step) || 0;
    }

    setEdges(enabled) {
      this.showEdges = Boolean(enabled);
    }

    setAutoRotate(enabled) {
      this.autoRotate = Boolean(enabled);
    }

    setAudio(sample, sensitivity) {
      this.audio = sample || ZERO_AUDIO;
      this.sensitivity = Number(sensitivity) || 1;
    }

    modelPoints() {
      if (this.mode === "101") {
        return this.projection.points;
      }

      const offsets = [
        [0, -0.105, 0.07],
        [0.095, 0.055, -0.035],
        [-0.095, 0.055, -0.035]
      ];
      return this.models.etq303.states.map((state) => {
        const base = this.projection.points[state.site];
        const offset = offsets[state.fibre];
        return [
          base[0] + offset[0],
          base[1] + offset[1],
          base[2] + offset[2]
        ];
      });
    }

    rotatePoint(point) {
      const yawCos = Math.cos(this.yaw);
      const yawSin = Math.sin(this.yaw);
      const pitchCos = Math.cos(this.pitch);
      const pitchSin = Math.sin(this.pitch);
      const yawX = point[0] * yawCos + point[2] * yawSin;
      const yawZ = -point[0] * yawSin + point[2] * yawCos;
      const pitchY = point[1] * pitchCos - yawZ * pitchSin;
      const pitchZ = point[1] * pitchSin + yawZ * pitchCos;
      return [yawX, pitchY, pitchZ];
    }

    projectPoint(point) {
      const rotated = this.rotatePoint(point);
      const audioScale = 1 + this.audio.rms * this.sensitivity * 0.22;
      const perspective = 1 / (3.25 - rotated[2] * 0.64);
      const scale = Math.min(this.width, this.height) * 1.18 * this.zoom * audioScale;
      return {
        x: this.width / 2 + rotated[0] * scale * perspective,
        y: this.height / 2 - rotated[1] * scale * perspective,
        z: rotated[2],
        perspective
      };
    }

    drawLine3D(start, end, color, width, alpha) {
      const left = this.projectPoint(start);
      const right = this.projectPoint(end);
      const context = this.context;
      context.beginPath();
      context.moveTo(left.x, left.y);
      context.lineTo(right.x, right.y);
      context.strokeStyle = color;
      context.globalAlpha = alpha;
      context.lineWidth = width;
      context.stroke();
    }

    drawGrid(colors) {
      const context = this.context;
      const gridExtent = 1.25;
      const gridStep = 0.25;
      context.save();
      for (let value = -1; value <= 1.001; value += gridStep) {
        this.drawLine3D(
          [-gridExtent, value, -gridExtent],
          [gridExtent, value, -gridExtent],
          colors.grid,
          1,
          0.34
        );
        this.drawLine3D(
          [value, -gridExtent, -gridExtent],
          [value, gridExtent, -gridExtent],
          colors.grid,
          1,
          0.34
        );
      }

      const origin = this.projectPoint([-gridExtent, -gridExtent, -gridExtent]);
      const axisX = this.projectPoint([gridExtent, -gridExtent, -gridExtent]);
      const axisY = this.projectPoint([-gridExtent, gridExtent, -gridExtent]);
      const axisZ = this.projectPoint([-gridExtent, -gridExtent, gridExtent]);
      context.globalAlpha = 0.92;
      context.strokeStyle = colors.axes;
      context.lineWidth = 1.4;
      context.beginPath();
      context.moveTo(origin.x, origin.y);
      context.lineTo(axisX.x, axisX.y);
      context.moveTo(origin.x, origin.y);
      context.lineTo(axisY.x, axisY.y);
      context.moveTo(origin.x, origin.y);
      context.lineTo(axisZ.x, axisZ.y);
      context.stroke();

      const fontFamily = getComputedStyle(this.canvas).fontFamily || "monospace";
      context.fillStyle = colors.muted;
      context.globalAlpha = 0.95;
      context.font = "12px " + fontFamily;
      context.fillText("x₁", axisX.x + 7, axisX.y + 3);
      context.fillText("x₂", axisY.x + 7, axisY.y + 3);
      context.fillText("x₃", axisZ.x + 7, axisZ.y + 3);
      context.restore();
    }

    drawEdges(points, colors) {
      if (!this.showEdges) {
        return;
      }

      const context = this.context;
      const screen = this.screenPoints;
      const edges = this.mode === "101"
        ? this.models.etq101.edges.map((edge) => [edge[0], edge[1], "base"])
        : this.models.etq303.liftedEdges;
      const baseAlpha = this.mode === "101" ? 0.105 : 0.055;
      const audioAlpha = clamp(
        baseAlpha + this.audio.mid * this.sensitivity * 0.08,
        baseAlpha,
        0.22
      );

      context.save();
      context.lineWidth = this.mode === "101" ? 0.72 : 0.52;
      for (const edgeType of ["base", "fibre"]) {
        context.beginPath();
        for (const [leftIndex, rightIndex, type] of edges) {
          if (type !== edgeType) {
            continue;
          }
          const left = screen[leftIndex];
          const right = screen[rightIndex];
          context.moveTo(left.x, left.y);
          context.lineTo(right.x, right.y);
        }
        context.strokeStyle = edgeType === "fibre" ? colors.fibre : colors.edge;
        context.globalAlpha = edgeType === "fibre" ? audioAlpha * 2.6 : audioAlpha;
        context.stroke();
      }
      context.restore();
    }

    pointColor(index, colors) {
      if (this.mode === "303") {
        const fibre = this.models.etq303.states[index].fibre;
        return colors.series[fibre];
      }
      const label = this.models.etq101.labels[index];
      if (label.kind === "fixed") {
        return colors.fixed;
      }
      return colors.series[label.internalTriality];
    }

    activeIndex() {
      if (this.mode === "101") {
        return this.step % 101;
      }
      return Core.eventAddress(this.step).tensorIndex;
    }

    render(timestamp) {
      const context = this.context;
      const deltaSeconds = this.lastTimestamp
        ? Math.min(0.05, (timestamp - this.lastTimestamp) / 1000)
        : 0;
      this.lastTimestamp = timestamp;

      if (this.autoRotate && !this.drag) {
        const audioDrive = 0.12 + this.audio.bass * this.sensitivity * 0.55;
        this.yaw += deltaSeconds * audioDrive;
      }

      const colors = {
        background: cssColor(this.canvas, "--canvas", "#0a0d0d"),
        grid: cssColor(this.canvas, "--grid", "#34403e"),
        axes: cssColor(this.canvas, "--axis", "#82908d"),
        muted: cssColor(this.canvas, "--muted", "#8b9895"),
        edge: cssColor(this.canvas, "--edge", "#83918d"),
        fibre: cssColor(this.canvas, "--fibre-edge", "#d7a957"),
        fixed: cssColor(this.canvas, "--fixed", "#e2d6bf"),
        series: [
          cssColor(this.canvas, "--fibre-0", "#d7a957"),
          cssColor(this.canvas, "--fibre-1", "#6faaa2"),
          cssColor(this.canvas, "--fibre-2", "#ba7059")
        ]
      };

      context.clearRect(0, 0, this.width, this.height);
      context.fillStyle = colors.background;
      context.globalAlpha = 1;
      context.fillRect(0, 0, this.width, this.height);
      this.drawGrid(colors);

      const points = this.modelPoints();
      this.screenPoints = points.map((point) => this.projectPoint(point));
      this.drawEdges(points, colors);

      const activeIndex = this.activeIndex();
      const order = this.screenPoints
        .map((point, index) => ({ ...point, index }))
        .sort((left, right) => left.z - right.z);
      const pointBoost = 1 + this.audio.rms * this.sensitivity * 5;

      context.save();
      for (const point of order) {
        const active = point.index === activeIndex;
        const baseRadius = this.mode === "101" ? 2.7 : 2.15;
        const band = this.mode === "303"
          ? [this.audio.bass, this.audio.mid, this.audio.treble][point.index % 3]
          : this.audio.mid;
        const radius = active
          ? 7.2 + this.audio.rms * this.sensitivity * 11
          : baseRadius * pointBoost * (0.9 + band * this.sensitivity * 0.65);
        context.beginPath();
        context.arc(point.x, point.y, radius, 0, Core.TAU);
        context.fillStyle = this.pointColor(point.index, colors);
        context.globalAlpha = active ? 1 : clamp(0.62 + point.z * 0.12, 0.34, 0.92);
        context.fill();
        if (active) {
          context.strokeStyle = colors.fixed;
          context.globalAlpha = 0.95;
          context.lineWidth = 2;
          context.stroke();
        }
      }
      context.restore();
    }
  }

  class SpirographView {
    constructor(svg, models) {
      this.svg = svg;
      this.models = models;
      this.mode = "303";
      this.step = 101;
      this.imprint = 0.65;
      this.audio = ZERO_AUDIO;
      this.sensitivity = 1;
      this.width = 640;
      this.height = 520;
      this.guideLayer = svg.querySelector("[data-layer='guide']");
      this.traceLayer = svg.querySelector("[data-layer='trace']");
      this.pointLayer = svg.querySelector("[data-layer='points']");
      this.activeLayer = svg.querySelector("[data-layer='active']");
      this.guidePath = null;
      this.siteMarkers = [];
      this.segments = [];
      this.eventMarkers = [];
      this.activeArm = null;
      this.activeSite = null;
      this.activeEvent = null;
      this.fibreGhosts = [];
      this.rebuild();
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(svg);
      this.resize();
    }

    setMode(mode) {
      const nextMode = mode === "101" ? "101" : "303";
      if (nextMode !== this.mode) {
        this.mode = nextMode;
        this.rebuild();
      }
    }

    setStep(step) {
      this.step = Number(step) || 0;
    }

    setImprint(value) {
      this.imprint = clamp(Number(value) || 0, 0, 1);
    }

    setAudio(sample, sensitivity) {
      this.audio = sample || ZERO_AUDIO;
      this.sensitivity = Number(sensitivity) || 1;
    }

    resize() {
      const bounds = this.svg.getBoundingClientRect();
      this.width = Math.max(320, Math.round(bounds.width || 640));
      this.height = Math.max(320, Math.round(bounds.height || 520));
      this.svg.setAttribute("viewBox", "0 0 " + this.width + " " + this.height);
      this.render();
    }

    maxSteps() {
      return this.mode === "101" ? 101 : 303;
    }

    rebuild() {
      this.guideLayer.replaceChildren();
      this.traceLayer.replaceChildren();
      this.pointLayer.replaceChildren();
      this.activeLayer.replaceChildren();
      this.siteMarkers = [];
      this.segments = [];
      this.eventMarkers = [];
      this.fibreGhosts = [];

      this.guidePath = createSvgElement("path", { "class": "spiro-guide" });
      this.guideLayer.appendChild(this.guidePath);

      for (let site = 0; site < 101; site += 1) {
        const marker = createSvgElement(
          site < 2 ? "rect" : "circle",
          { "class": "spiro-site" }
        );
        this.guideLayer.appendChild(marker);
        this.siteMarkers.push({ element: marker, shape: site < 2 ? "square" : "circle" });
      }

      for (let index = 0; index < this.maxSteps(); index += 1) {
        const classIndex = this.mode === "303"
          ? index % 3
          : (this.models.etq101.labels[index].internalTriality ?? 0);
        const segment = createSvgElement("path", {
          "class": "spiro-segment",
          "data-class": classIndex
        });
        this.traceLayer.appendChild(segment);
        this.segments.push(segment);

        const eventMarker = createSvgElement("circle", {
          "class": "spiro-event",
          "data-class": classIndex,
          "r": 2.1
        });
        this.pointLayer.appendChild(eventMarker);
        this.eventMarkers.push(eventMarker);
      }

      this.activeArm = createSvgElement("line", { "class": "spiro-arm" });
      this.activeSite = createSvgElement("circle", {
        "class": "spiro-active-site",
        "r": 5
      });
      this.activeEvent = createSvgElement("circle", {
        "class": "spiro-active-event",
        "r": 7
      });
      this.activeLayer.appendChild(this.activeArm);
      this.activeLayer.appendChild(this.activeSite);

      if (this.mode === "303") {
        for (let fibre = 0; fibre < 3; fibre += 1) {
          const ghost = createSvgElement("circle", {
            "class": "spiro-ghost",
            "data-class": fibre,
            "r": 4
          });
          this.activeLayer.appendChild(ghost);
          this.fibreGhosts.push(ghost);
        }
      }
      this.activeLayer.appendChild(this.activeEvent);
    }

    layout() {
      const extent = Math.min(this.width, this.height);
      const audioExpansion = 1 + this.audio.rms * this.sensitivity * 0.45;
      return {
        centerX: this.width / 2,
        centerY: this.height / 2,
        baseRadius: extent * 0.28,
        localRadius: extent * (this.mode === "303" ? 0.13 : 0.095) * audioExpansion,
        warpRadius: extent * 0.05
      };
    }

    potential(site) {
      return this.models.etq101.labels[site].degreePotential;
    }

    interpolatedPotential(position) {
      const wrapped = ((position % 101) + 101) % 101;
      const left = Math.floor(wrapped);
      const right = (left + 1) % 101;
      const fraction = wrapped - left;
      return this.potential(left) * (1 - fraction) + this.potential(right) * fraction;
    }

    basePoint(position) {
      const layout = this.layout();
      const angle = -Math.PI / 2 + Core.TAU * position / 101;
      const radius = layout.baseRadius +
        layout.warpRadius * this.imprint * this.interpolatedPotential(position);
      return {
        x: layout.centerX + radius * Math.cos(angle),
        y: layout.centerY + radius * Math.sin(angle)
      };
    }

    internalOffset(site) {
      const label = this.models.etq101.labels[site];
      if (label.kind === "fixed") {
        return { x: 0, y: 0 };
      }
      const layout = this.layout();
      const angle = -Math.PI / 2 + Core.TAU * label.internalTriality / 3;
      return {
        x: layout.localRadius * Math.cos(angle),
        y: layout.localRadius * Math.sin(angle)
      };
    }

    pointAt101(position) {
      const wrapped = ((position % 101) + 101) % 101;
      const left = Math.floor(wrapped);
      const right = (left + 1) % 101;
      const fraction = wrapped - left;
      const leftOffset = this.internalOffset(left);
      const rightOffset = this.internalOffset(right);
      const base = this.basePoint(position);
      return {
        x: base.x + leftOffset.x * (1 - fraction) + rightOffset.x * fraction,
        y: base.y + leftOffset.y * (1 - fraction) + rightOffset.y * fraction
      };
    }

    pointAt303(position) {
      const layout = this.layout();
      const base = this.basePoint(position);
      const fibreAngle = -Math.PI / 2 + Core.TAU * position / 3;
      return {
        x: base.x + layout.localRadius * Math.cos(fibreAngle),
        y: base.y + layout.localRadius * Math.sin(fibreAngle)
      };
    }

    pointAt(position) {
      return this.mode === "303"
        ? this.pointAt303(position)
        : this.pointAt101(position);
    }

    fibrePoint(site, fibre) {
      const layout = this.layout();
      const base = this.basePoint(site);
      const angle = -Math.PI / 2 + Core.TAU * fibre / 3;
      return {
        x: base.x + layout.localRadius * Math.cos(angle),
        y: base.y + layout.localRadius * Math.sin(angle)
      };
    }

    segmentPath(index) {
      const parts = [];
      const samples = 5;
      for (let sample = 0; sample <= samples; sample += 1) {
        const point = this.pointAt(index + sample / samples);
        parts.push(
          (sample === 0 ? "M " : "L ") +
          point.x.toFixed(2) + " " + point.y.toFixed(2)
        );
      }
      return parts.join(" ");
    }

    placeSiteMarker(entry, point, fixed) {
      if (entry.shape === "square") {
        const size = fixed ? 3 : 2;
        entry.element.setAttribute("x", (point.x - size).toFixed(2));
        entry.element.setAttribute("y", (point.y - size).toFixed(2));
        entry.element.setAttribute("width", String(size * 2));
        entry.element.setAttribute("height", String(size * 2));
      } else {
        entry.element.setAttribute("cx", point.x.toFixed(2));
        entry.element.setAttribute("cy", point.y.toFixed(2));
        entry.element.setAttribute("r", "1.7");
      }
    }

    render() {
      const guideParts = [];
      for (let site = 0; site <= 101; site += 1) {
        const point = this.basePoint(site % 101);
        guideParts.push(
          (site === 0 ? "M " : "L ") +
          point.x.toFixed(2) + " " + point.y.toFixed(2)
        );
      }
      this.guidePath.setAttribute("d", guideParts.join(" "));

      this.siteMarkers.forEach((entry, site) => {
        this.placeSiteMarker(entry, this.basePoint(site), site < 2);
      });

      this.segments.forEach((segment, index) => {
        segment.setAttribute("d", this.segmentPath(index));
        segment.classList.toggle("is-visited", index < this.step);
      });

      this.eventMarkers.forEach((marker, index) => {
        const point = this.pointAt(index);
        marker.setAttribute("cx", point.x.toFixed(2));
        marker.setAttribute("cy", point.y.toFixed(2));
        marker.classList.toggle(
          "is-visited",
          index <= Math.min(this.step, this.maxSteps() - 1)
        );
      });

      const currentSite = this.step % 101;
      const currentClass = this.mode === "303"
        ? this.step % 3
        : (this.models.etq101.labels[currentSite].internalTriality ?? 0);
      const base = this.basePoint(currentSite);
      const event = this.pointAt(this.step);
      this.activeArm.setAttribute("x1", base.x.toFixed(2));
      this.activeArm.setAttribute("y1", base.y.toFixed(2));
      this.activeArm.setAttribute("x2", event.x.toFixed(2));
      this.activeArm.setAttribute("y2", event.y.toFixed(2));
      this.activeSite.setAttribute("cx", base.x.toFixed(2));
      this.activeSite.setAttribute("cy", base.y.toFixed(2));
      this.activeEvent.setAttribute("cx", event.x.toFixed(2));
      this.activeEvent.setAttribute("cy", event.y.toFixed(2));
      this.activeEvent.setAttribute("data-class", String(currentClass));
      this.activeEvent.setAttribute(
        "r",
        String(7 + this.audio.rms * this.sensitivity * 10)
      );

      this.fibreGhosts.forEach((ghost, fibre) => {
        const point = this.fibrePoint(currentSite, fibre);
        ghost.setAttribute("cx", point.x.toFixed(2));
        ghost.setAttribute("cy", point.y.toFixed(2));
        ghost.classList.toggle("is-current", fibre === currentClass);
      });

      this.traceLayer.style.opacity = String(
        clamp(0.72 + this.audio.treble * this.sensitivity * 0.22, 0.72, 1)
      );
    }
  }

  class SpectrumView {
    constructor(canvas) {
      this.canvas = canvas;
      this.context = canvas.getContext("2d");
      this.width = 640;
      this.height = 90;
      this.dpr = 1;
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
      this.resize();
    }

    resize() {
      const bounds = this.canvas.getBoundingClientRect();
      this.width = Math.max(280, Math.round(bounds.width || 640));
      this.height = Math.max(54, Math.round(bounds.height || 90));
      this.dpr = clamp(globalThis.devicePixelRatio || 1, 1, 2);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.context.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    render(sample, sensitivity) {
      const context = this.context;
      const spectrum = sample?.spectrum || ZERO_AUDIO.spectrum;
      const background = cssColor(this.canvas, "--canvas", "#0a0d0d");
      const grid = cssColor(this.canvas, "--grid", "#34403e");
      const series = cssColor(this.canvas, "--fibre-0", "#d7a957");
      context.clearRect(0, 0, this.width, this.height);
      context.fillStyle = background;
      context.fillRect(0, 0, this.width, this.height);
      context.strokeStyle = grid;
      context.globalAlpha = 0.5;
      context.lineWidth = 1;
      for (let row = 1; row < 4; row += 1) {
        const y = row * this.height / 4;
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(this.width, y);
        context.stroke();
      }

      const bars = Math.min(64, spectrum.length);
      const gap = 2;
      const barWidth = Math.max(1, (this.width - gap * (bars - 1)) / bars);
      context.fillStyle = series;
      context.globalAlpha = 0.86;
      for (let index = 0; index < bars; index += 1) {
        const sourceIndex = Math.floor(index * spectrum.length / bars);
        const unit = clamp(
          spectrum[sourceIndex] / 255 * (Number(sensitivity) || 1),
          0,
          1
        );
        const barHeight = Math.max(1, unit * (this.height - 8));
        context.fillRect(
          index * (barWidth + gap),
          this.height - barHeight,
          barWidth,
          barHeight
        );
      }
      context.globalAlpha = 1;
    }
  }

  return Object.freeze({
    ZERO_AUDIO,
    ThreeDAtlas,
    SpirographView,
    SpectrumView
  });
});
