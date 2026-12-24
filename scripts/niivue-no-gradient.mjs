// NiiVue 0.69.0 builds a gradient texture (and a temporary one) of 4 bytes per voxel on every volume update,
// though they are only sampled when render lighting is on, which this page never turns on. On a 512x512x133 CT
// that took the browser past 3 GB and it dropped WebGL. This build step makes the call conditional. It throws
// when the library's code no longer reads as expected, so an upgrade cannot silently bring the memory back.
const CALL = /(this\.volumeTexture = outTexture;\s+)(this\.gradientTexture = gradientGL\(\{)/g;

export function skipGradient(code) {
  const found = code.match(CALL)?.length ?? 0;
  if (found !== 1) throw new Error(`niivue-no-gradient: expected one gradient call in NiiVue, found ${found}`);
  return code.replace(CALL, "$1if (this.gradientTextureAmount > 0) $2");
}

export function niivueNoGradient() {
  return {
    name: "niivue-no-gradient",
    transform(code, id) {
      if (/@niivue[\\/]niivue[\\/]build[\\/]niivue[\\/]index\.js/.test(id)) return skipGradient(code);
    },
  };
}
