// SPDX-License-Identifier: MPL-2.0
const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("../js/etq-core.js");
const Audio = require("../js/audio-reactive.js");

test("constructs the exact doubled-integer E8 root realization", () => {
  const roots = Core.generateE8RootsDoubled();
  const fixture = Core.validateAmbientRoots(roots);
  assert.deepEqual(fixture, {
    total: 240,
    integer: 112,
    halfInteger: 128,
    doubledNormSquared: 8
  });
  assert.equal(new Set(roots.map((root) => root.join(","))).size, 240);
});

test("embedded D4 triality preserves E8 and has order three", () => {
  const roots = Core.generateE8RootsDoubled();
  const rootKeys = new Set(roots.map((root) => root.join(",")));
  for (const root of roots) {
    const once = Core.applyTrialityDoubled(root);
    const twice = Core.applyTrialityDoubled(once);
    const thrice = Core.applyTrialityDoubled(twice);
    assert.ok(rootKeys.has(once.join(",")));
    assert.deepEqual(thrice, root);
  }
});

test("reproduces the preserved ETQ-101 selector and graph fixtures", () => {
  const model = Core.createETQ101Model();
  assert.equal(model.fixedAmbient.length, 12);
  assert.equal(model.cyclesAmbient.length, 76);
  assert.equal(model.labels.length, 101);
  assert.equal(model.labels.filter((label) => label.kind === "fixed").length, 2);
  assert.equal(model.labels.filter((label) => label.kind === "orbit").length, 99);
  assert.equal(model.edgeCount, 1687);
  assert.equal(model.degrees.reduce((sum, degree) => sum + degree, 0), 3374);
  assert.equal(Math.min(...model.degrees), 22);
  assert.equal(Math.max(...model.degrees), 55);
  assert.deepEqual(model.degreeDistribution, {
    22: 12,
    23: 6,
    30: 12,
    32: 24,
    33: 12,
    34: 6,
    40: 6,
    42: 12,
    43: 6,
    44: 3,
    55: 2
  });
  assert.equal(
    model.labels.reduce(
      (sum, label) => sum + label.degreePotentialNumerator,
      0
    ),
    0
  );
});

test("preserves the reversible 101-note symbolic codebook", () => {
  const notes = Core.createETQ101Model().labels.map((label) => label.midi);
  assert.equal(new Set(notes).size, 101);
  assert.deepEqual(
    notes.slice().sort((left, right) => left - right),
    Array.from({ length: 101 }, (_, index) => index + 13)
  );
});

test("constructs the exact ETQ-303 CRT event traversal", () => {
  const model = Core.createETQ303Model();
  assert.equal(model.states.length, 303);
  assert.equal(model.events.length, 303);
  assert.equal(model.edgeCount, 5364);
  assert.equal(
    new Set(model.events.map((event) => event.site + ":" + event.fibre)).size,
    303
  );

  for (const event of model.events) {
    assert.equal(event.site, event.sequenceIndex % 101);
    assert.equal(event.fibre, event.sequenceIndex % 3);
    assert.equal(event.tensorIndex, 3 * event.site + event.fibre);
    assert.equal(
      event.nextTensorIndex,
      3 * event.nextSite + event.nextFibre
    );
  }

  assert.deepEqual(model.phaseExponents, [3, 2, 3]);
  assert.deepEqual(model.phaseSymbols, ["−i", "−1", "−i"]);
  assert.equal(model.events[101].site, 0);
  assert.equal(model.events[101].fibre, 2);
  assert.equal(model.events[101].tensorIndex, 2);
  assert.equal(model.events[202].site, 0);
  assert.equal(model.events[202].fibre, 1);
  assert.equal(model.events[202].tensorIndex, 1);
  assert.equal(model.events.at(-1).accumulatedSymbolAfter, "1");
});

test("proves support closure first occurs at 303 steps", () => {
  for (let step = 1; step < 303; step += 1) {
    const siteClosed = step % 101 === 0;
    const fibreClosed = step % 3 === 0;
    assert.equal(siteClosed && fibreClosed, false);
  }
  assert.equal(303 % 101, 0);
  assert.equal(303 % 3, 0);
});

test("reproduces the ETQ-303 lifted degree distribution", () => {
  const model = Core.createETQ303Model();
  assert.deepEqual(model.degreeDistribution, {
    24: 36,
    25: 18,
    32: 36,
    34: 72,
    35: 36,
    36: 18,
    42: 18,
    44: 36,
    45: 18,
    46: 9,
    57: 6
  });
});

test("builds orthonormal authored 3D projection frames", () => {
  for (const name of ["golden", "triality", "cartan"]) {
    const frame = Core.projectionFrame(name);
    assert.equal(frame.length, 3);
    for (let left = 0; left < 3; left += 1) {
      assert.ok(Math.abs(Core.dot(frame[left], frame[left]) - 1) < 1e-12);
      for (let right = left + 1; right < 3; right += 1) {
        assert.ok(Math.abs(Core.dot(frame[left], frame[right])) < 1e-12);
      }
    }
  }
});

test("keeps the audio mapping explicitly receiver-side", () => {
  const models = Core.buildModels();
  const state101 = Audio.receiverState(models, "101", 0, 432);
  const state303 = Audio.receiverState(models, "303", 101, 432);
  assert.equal(state101.site, 0);
  assert.equal(state303.site, 0);
  assert.equal(state303.fibre, 2);
  assert.equal(state303.phaseSymbol, "−i");
  assert.ok(state101.frequency > 0);
  assert.ok(state303.frequency > 0);
});
