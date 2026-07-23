// SPDX-License-Identifier: MPL-2.0
(function (global, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.ETQCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TAU = Math.PI * 2;
  const PHI = (1 + Math.sqrt(5)) / 2;
  const VERSION = "1.0.0";
  const TRIALITY_MATRIX_NUMERATOR = Object.freeze([
    Object.freeze([1, 1, 1, 1]),
    Object.freeze([1, 1, -1, -1]),
    Object.freeze([1, -1, 1, -1]),
    Object.freeze([-1, 1, 1, -1])
  ]);
  const PHASE_EXPONENTS = Object.freeze([3, 2, 3]);
  const PHASE_SYMBOLS = Object.freeze(["−i", "−1", "−i"]);
  const INTERNAL_LANES = Object.freeze(["low", "mid", "high"]);
  const INVARIANTS = Object.freeze({
    ambientRoots: 240,
    integerRoots: 112,
    halfIntegerRoots: 128,
    doubledNormSquared: 8,
    fixedAmbientRoots: 12,
    ambientThreeCycles: 76,
    selectedSites: 101,
    selectedFixed: 2,
    selectedOrbits: 33,
    selectedOrbitStates: 99,
    baseEdges: 1687,
    baseDegreeSum: 3374,
    baseDegreeMin: 22,
    baseDegreeMax: 55,
    degreePotentialScale: 2181,
    externalFibreStates: 3,
    tensorStates: 303,
    liftedEdges: 5364,
    liftedDegreeMin: 24,
    liftedDegreeMax: 57,
    operatorOrder: 303,
    scl: Object.freeze([1, -2, 1])
  });

  function compareVectors(left, right) {
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) {
        return left[index] - right[index];
      }
    }
    return 0;
  }

  function vectorsEqual(left, right) {
    return left.every((value, index) => value === right[index]);
  }

  function vectorKey(vector) {
    return vector.join(",");
  }

  function dot(left, right) {
    let value = 0;
    for (let index = 0; index < left.length; index += 1) {
      value += left[index] * right[index];
    }
    return value;
  }

  function norm(vector) {
    return Math.sqrt(dot(vector, vector));
  }

  function normalize(vector) {
    const length = norm(vector);
    if (length < 1e-12) {
      throw new Error("Cannot normalize a zero vector.");
    }
    return vector.map((value) => value / length);
  }

  function generateE8RootsDoubled() {
    const roots = [];
    const signs = [-2, 2];

    for (let first = 0; first < 8; first += 1) {
      for (let second = first + 1; second < 8; second += 1) {
        for (const leftSign of signs) {
          for (const rightSign of signs) {
            const vector = new Array(8).fill(0);
            vector[first] = leftSign;
            vector[second] = rightSign;
            roots.push(vector);
          }
        }
      }
    }

    for (let mask = 0; mask < 256; mask += 1) {
      let minusCount = 0;
      const vector = [];
      for (let coordinate = 0; coordinate < 8; coordinate += 1) {
        const negative = ((mask >> coordinate) & 1) === 1;
        vector.push(negative ? -1 : 1);
        if (negative) {
          minusCount += 1;
        }
      }
      if (minusCount % 2 === 0) {
        roots.push(vector);
      }
    }

    roots.sort(compareVectors);
    return roots;
  }

  function rootFamily(doubledRoot) {
    return doubledRoot.some((value) => Math.abs(value) === 2) ? "integer" : "half-integer";
  }

  function validateAmbientRoots(roots) {
    if (!Array.isArray(roots) || roots.length !== INVARIANTS.ambientRoots) {
      throw new Error("The ambient E8 realization must contain 240 roots.");
    }

    const keys = new Set();
    let integerRoots = 0;
    let halfIntegerRoots = 0;
    for (const root of roots) {
      if (!Array.isArray(root) || root.length !== 8) {
        throw new Error("Every doubled E8 root must have eight coordinates.");
      }
      if (dot(root, root) !== INVARIANTS.doubledNormSquared) {
        throw new Error("Every doubled E8 root must have squared norm eight.");
      }
      keys.add(vectorKey(root));
      if (rootFamily(root) === "integer") {
        integerRoots += 1;
      } else {
        halfIntegerRoots += 1;
      }
    }

    if (
      keys.size !== INVARIANTS.ambientRoots ||
      integerRoots !== INVARIANTS.integerRoots ||
      halfIntegerRoots !== INVARIANTS.halfIntegerRoots
    ) {
      throw new Error("The E8 root-family fixtures did not reproduce.");
    }

    return Object.freeze({
      total: roots.length,
      integer: integerRoots,
      halfInteger: halfIntegerRoots,
      doubledNormSquared: INVARIANTS.doubledNormSquared
    });
  }

  function applyTrialityDoubled(root) {
    const output = [];
    for (const offset of [0, 4]) {
      for (const row of TRIALITY_MATRIX_NUMERATOR) {
        let numerator = 0;
        for (let column = 0; column < 4; column += 1) {
          numerator += row[column] * root[offset + column];
        }
        if (numerator % 2 !== 0) {
          throw new Error("Embedded triality left the doubled-integer lattice.");
        }
        output.push(numerator / 2);
      }
    }
    return output;
  }

  function midiForLabel(kind, fixedIndex, orbitIndex, internalTriality) {
    if (kind === "fixed") {
      return fixedIndex === 0 ? 13 : 113;
    }
    return 14 + 33 * internalTriality + orbitIndex;
  }

  function degreeDistribution(values) {
    const counts = {};
    for (const value of values) {
      counts[value] = (counts[value] || 0) + 1;
    }
    return counts;
  }

  function createETQ101Model() {
    const ambientRoots = generateE8RootsDoubled();
    const ambientFixture = validateAmbientRoots(ambientRoots);
    const rootSet = new Set(ambientRoots.map(vectorKey));
    const seen = new Set();
    const fixed = [];
    const cycles = [];

    for (const root of ambientRoots) {
      const key = vectorKey(root);
      if (seen.has(key)) {
        continue;
      }

      const tau1 = applyTrialityDoubled(root);
      const tau2 = applyTrialityDoubled(tau1);
      const tau3 = applyTrialityDoubled(tau2);
      if (
        !rootSet.has(vectorKey(tau1)) ||
        !rootSet.has(vectorKey(tau2)) ||
        !vectorsEqual(tau3, root)
      ) {
        throw new Error("Embedded D4 triality failed its order-three root-set invariant.");
      }

      if (vectorsEqual(root, tau1)) {
        fixed.push(root);
        seen.add(key);
      } else {
        const unordered = [root, tau1, tau2];
        unordered.forEach((member) => seen.add(vectorKey(member)));
        const representative = unordered.slice().sort(compareVectors)[0];
        cycles.push({
          representative,
          orbit: [
            representative,
            applyTrialityDoubled(representative),
            applyTrialityDoubled(applyTrialityDoubled(representative))
          ]
        });
      }
    }

    fixed.sort(compareVectors);
    cycles.sort((left, right) => compareVectors(left.representative, right.representative));
    if (
      fixed.length !== INVARIANTS.fixedAmbientRoots ||
      cycles.length !== INVARIANTS.ambientThreeCycles
    ) {
      throw new Error("The ambient triality decomposition must be 12 + 76(3).");
    }

    const selectedDoubled = [fixed[0], fixed[1]];
    const labels = [
      {
        index: 0,
        kind: "fixed",
        fixedIndex: 0,
        orbitIndex: null,
        internalTriality: null,
        internalLane: null
      },
      {
        index: 1,
        kind: "fixed",
        fixedIndex: 1,
        orbitIndex: null,
        internalTriality: null,
        internalLane: null
      }
    ];

    for (let orbitIndex = 0; orbitIndex < INVARIANTS.selectedOrbits; orbitIndex += 1) {
      const orbit = cycles[orbitIndex].orbit;
      for (let internalTriality = 0; internalTriality < 3; internalTriality += 1) {
        const index = 2 + 3 * orbitIndex + internalTriality;
        selectedDoubled.push(orbit[internalTriality]);
        labels.push({
          index,
          kind: "orbit",
          fixedIndex: null,
          orbitIndex,
          internalTriality,
          internalLane: INTERNAL_LANES[internalTriality]
        });
      }
    }

    if (selectedDoubled.length !== INVARIANTS.selectedSites) {
      throw new Error("The preserved selector must contain 101 root labels.");
    }

    const adjacency = Array.from(
      { length: INVARIANTS.selectedSites },
      () => new Uint8Array(INVARIANTS.selectedSites)
    );
    const degrees = new Array(INVARIANTS.selectedSites).fill(0);
    const edges = [];

    for (let left = 0; left < selectedDoubled.length; left += 1) {
      for (let right = left + 1; right < selectedDoubled.length; right += 1) {
        if (dot(selectedDoubled[left], selectedDoubled[right]) === 4) {
          adjacency[left][right] = 1;
          adjacency[right][left] = 1;
          degrees[left] += 1;
          degrees[right] += 1;
          edges.push([left, right]);
        }
      }
    }

    const degreeSum = degrees.reduce((sum, value) => sum + value, 0);
    if (
      edges.length !== INVARIANTS.baseEdges ||
      degreeSum !== INVARIANTS.baseDegreeSum ||
      Math.min(...degrees) !== INVARIANTS.baseDegreeMin ||
      Math.max(...degrees) !== INVARIANTS.baseDegreeMax
    ) {
      throw new Error("The preserved ETQ-101 selected-root graph fixtures did not reproduce.");
    }

    labels.forEach((label, index) => {
      const doubledRoot = selectedDoubled[index];
      label.rootDoubled = doubledRoot.slice();
      label.root = doubledRoot.map((value) => value / 2);
      label.family = rootFamily(doubledRoot);
      label.degree = degrees[index];
      label.liftedDegree = degrees[index] + 2;
      label.degreePotentialNumerator = 101 * degrees[index] - INVARIANTS.baseDegreeSum;
      label.degreePotential = label.degreePotentialNumerator / INVARIANTS.degreePotentialScale;
      label.midi = midiForLabel(
        label.kind,
        label.fixedIndex,
        label.orbitIndex,
        label.internalTriality
      );
      label.curvature = label.internalTriality === null
        ? null
        : INVARIANTS.scl[label.internalTriality];
    });

    const familyCounts = degreeDistribution(labels.map((label) => label.family));
    if (familyCounts.integer !== 41 || familyCounts["half-integer"] !== 60) {
      throw new Error("The selected root-family fixture must be 41 + 60.");
    }

    return {
      profile: "ETQ-101-v2-selected-root-model",
      dimension: 101,
      ambientFixture,
      ambientRoots,
      fixedAmbient: fixed,
      cyclesAmbient: cycles,
      selectedDoubled,
      labels,
      adjacency,
      degrees,
      edges,
      edgeCount: edges.length,
      degreeDistribution: degreeDistribution(degrees)
    };
  }

  function tensorIndex(site, fibre) {
    return 3 * site + fibre;
  }

  function tensorAddress(index) {
    return {
      site: Math.floor(index / 3),
      fibre: index % 3
    };
  }

  function gaussianSymbol(exponent) {
    return ["1", "i", "−1", "−i"][((exponent % 4) + 4) % 4];
  }

  function createETQ303Model(etq101) {
    const base = etq101 || createETQ101Model();
    const states = [];
    const events = [];
    const liftedEdges = [];

    for (let site = 0; site < INVARIANTS.selectedSites; site += 1) {
      for (let fibre = 0; fibre < INVARIANTS.externalFibreStates; fibre += 1) {
        states.push({
          tensorIndex: tensorIndex(site, fibre),
          site,
          fibre,
          siteLabel: base.labels[site],
          liftedDegree: base.degrees[site] + 2
        });
      }
    }

    for (let fibre = 0; fibre < 3; fibre += 1) {
      for (const [left, right] of base.edges) {
        liftedEdges.push([tensorIndex(left, fibre), tensorIndex(right, fibre), "base"]);
      }
    }
    for (let site = 0; site < INVARIANTS.selectedSites; site += 1) {
      liftedEdges.push([tensorIndex(site, 0), tensorIndex(site, 1), "fibre"]);
      liftedEdges.push([tensorIndex(site, 1), tensorIndex(site, 2), "fibre"]);
      liftedEdges.push([tensorIndex(site, 2), tensorIndex(site, 0), "fibre"]);
    }

    let accumulatedExponent = 0;
    const addressKeys = new Set();
    for (let sequenceIndex = 0; sequenceIndex < INVARIANTS.tensorStates; sequenceIndex += 1) {
      const site = sequenceIndex % 101;
      const fibre = sequenceIndex % 3;
      const phaseExponent = PHASE_EXPONENTS[fibre];
      const currentTensorIndex = tensorIndex(site, fibre);
      const nextSequenceIndex = (sequenceIndex + 1) % 303;
      const nextSite = nextSequenceIndex % 101;
      const nextFibre = nextSequenceIndex % 3;
      const accumulatedBefore = accumulatedExponent;
      accumulatedExponent = (accumulatedExponent + phaseExponent) % 4;
      addressKeys.add(site + ":" + fibre);

      events.push({
        sequenceIndex,
        tensorIndex: currentTensorIndex,
        site,
        fibre,
        phaseExponent,
        phaseSymbol: PHASE_SYMBOLS[fibre],
        accumulatedExponentBefore: accumulatedBefore,
        accumulatedSymbolBefore: gaussianSymbol(accumulatedBefore),
        accumulatedExponentAfter: accumulatedExponent,
        accumulatedSymbolAfter: gaussianSymbol(accumulatedExponent),
        nextSequenceIndex,
        nextTensorIndex: tensorIndex(nextSite, nextFibre),
        nextSite,
        nextFibre,
        siteLabel: base.labels[site]
      });
    }

    if (
      states.length !== INVARIANTS.tensorStates ||
      addressKeys.size !== INVARIANTS.tensorStates ||
      liftedEdges.length !== INVARIANTS.liftedEdges ||
      accumulatedExponent !== 0
    ) {
      throw new Error("The ETQ-303 tensor, CRT, graph, or phase fixtures did not reproduce.");
    }

    const liftedDegrees = states.map((state) => state.liftedDegree);
    if (
      Math.min(...liftedDegrees) !== INVARIANTS.liftedDegreeMin ||
      Math.max(...liftedDegrees) !== INVARIANTS.liftedDegreeMax
    ) {
      throw new Error("The ETQ-303 lifted degree range did not reproduce.");
    }

    return {
      profile: "ETQ-303-v3-full-qutrit-event-protocol",
      dimension: 303,
      base,
      states,
      events,
      liftedEdges,
      edgeCount: liftedEdges.length,
      degreeDistribution: degreeDistribution(liftedDegrees),
      phaseExponents: PHASE_EXPONENTS.slice(),
      phaseSymbols: PHASE_SYMBOLS.slice(),
      order: INVARIANTS.operatorOrder
    };
  }

  function selectorAddress(appliedSteps) {
    const normalized = ((appliedSteps % 101) + 101) % 101;
    return { site: normalized };
  }

  function eventAddress(appliedSteps) {
    const normalized = ((appliedSteps % 303) + 303) % 303;
    return {
      sequenceIndex: normalized,
      site: normalized % 101,
      fibre: normalized % 3,
      tensorIndex: tensorIndex(normalized % 101, normalized % 3)
    };
  }

  function orthonormalize(candidates) {
    const frame = [];
    for (const candidate of candidates) {
      let vector = candidate.slice();
      for (const basis of frame) {
        const component = dot(vector, basis);
        vector = vector.map((value, index) => value - component * basis[index]);
      }
      frame.push(normalize(vector));
    }
    return frame;
  }

  function projectionFrame(name) {
    if (name === "triality") {
      return orthonormalize([
        [1, 1, 1, 1, -1, -1, -1, -1],
        [1, 1, -1, -1, 1, 1, -1, -1],
        [1, -1, 1, -1, 1, -1, 1, -1]
      ]);
    }
    if (name === "cartan") {
      return orthonormalize([
        [1, -1, 0, 0, 0, 0, 0, 0],
        [0, 1, -1, 0, 0, 0, 0, 0],
        [0, 0, 1, -1, 0, 0, 0, 0]
      ]);
    }
    return orthonormalize([
      Array.from({ length: 8 }, (_, index) => PHI ** (-index)),
      [1, -1, 2, -2, 3, -3, 5, -5],
      [Math.sqrt(2), Math.sqrt(3), Math.sqrt(5), Math.sqrt(7), Math.sqrt(11), Math.sqrt(13), Math.sqrt(17), Math.sqrt(19)]
    ]);
  }

  function projectSelected3D(etq101, frameName) {
    const frame = projectionFrame(frameName || "golden");
    const raw = etq101.selectedDoubled.map((doubledRoot) => {
      const root = doubledRoot.map((value) => value / 2);
      return frame.map((axis) => dot(root, axis));
    });
    const scale = Math.max(...raw.flatMap((point) => point.map(Math.abs))) || 1;
    return {
      frame,
      points: raw.map((point) => point.map((value) => value / scale)),
      scale
    };
  }

  function canonicalize(value) {
    if (Array.isArray(value)) {
      return value.map(canonicalize);
    }
    if (value && typeof value === "object") {
      return Object.keys(value).sort().reduce((result, key) => {
        result[key] = canonicalize(value[key]);
        return result;
      }, {});
    }
    return value;
  }

  function canonicalJson(value) {
    return JSON.stringify(canonicalize(value), null, 2);
  }

  function buildModels() {
    const etq101 = createETQ101Model();
    const etq303 = createETQ303Model(etq101);
    return { etq101, etq303 };
  }

  return Object.freeze({
    VERSION,
    TAU,
    PHI,
    INVARIANTS,
    TRIALITY_MATRIX_NUMERATOR,
    PHASE_EXPONENTS,
    PHASE_SYMBOLS,
    INTERNAL_LANES,
    compareVectors,
    dot,
    generateE8RootsDoubled,
    validateAmbientRoots,
    rootFamily,
    applyTrialityDoubled,
    degreeDistribution,
    createETQ101Model,
    createETQ303Model,
    tensorIndex,
    tensorAddress,
    gaussianSymbol,
    selectorAddress,
    eventAddress,
    projectionFrame,
    projectSelected3D,
    canonicalJson,
    buildModels
  });
});
