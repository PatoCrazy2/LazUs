/**
 * Shared 100% procedural WebGL GLSL library for LazUs's high-gloss pearl-pink liquid satin.
 * Uses isotropic physical coordinates (`viewport / min(viewport.x, viewport.y)`) and the exact
 * trochoidal pleat & studio clearcoat math from `ViscousGlitterCrown.tsx`, driven by continuous
 * `u_time` (`SILK_EPOCH_MS`) so `LiquidSilkBackground` and `LiquidCrystalCard` match pixel-for-pixel.
 */
export const LIQUID_SILK_AMBIENT_GLSL = `
  // C-infinity trochoidal wave shaping: taut, crisp silk pleats without hard kinks
  float silkTrochoid(float x) {
    return sin(x + 0.54 * sin(x));
  }

  // Maps normalized screen UV [0..1] to isotropic physical silk space (zero portrait zoom/stretch)
  vec2 screenUvToSilkPos(vec2 screenUv, vec2 viewport) {
    float minDim = max(min(viewport.x, viewport.y), 1.0);
    return (screenUv - 0.5) * (viewport / minDim) * 1.30;
  }

  // Exact harmonic domain-warped liquid satin height field matching ViscousGlitterCrown
  float evalAmbientSilkDrape(vec2 silkPos, float t, float intensity) {
    vec2 creep = vec2(14.2, 8.6) + vec2(t * 0.062, -t * 0.046) * intensity;
    vec2 slosh = vec2(sin(t * 0.24) * 0.16, cos(t * 0.19) * 0.14) * intensity;

    vec2 p = silkPos * 2.35 - creep;

    // Stage 1: Broad sweeping S-curve drape
    vec2 w1 = vec2(
      sin(p.y * 2.15 - p.x * 0.95 + 0.65),
      cos(p.x * 1.90 + p.y * 0.90 + 1.25)
    );
    vec2 q = p + w1 * 0.58 + slosh * 0.28;

    // Stage 2: Nested C-shaped satin lobes & fluid cross-folds
    vec2 w2 = vec2(
      sin(q.y * 3.25 + q.x * 1.65 + 2.10),
      cos(q.x * 2.80 - q.y * 1.75 + 0.45)
    );
    vec2 r = q + w2 * 0.36;

    // Stage 3: Taut primary diagonal drape + curved lobes + fine nested silk pleats
    float mainDrape = silkTrochoid(r.x * 2.15 - r.y * 1.55 + 0.35);
    float sideLobe = silkTrochoid(r.x * 1.65 + r.y * 2.60 + 1.85);
    float finePleat = sin(r.x * 4.10 - r.y * 3.15 + mainDrape * 1.55);

    float raw = mainDrape * 0.48 + sideLobe * 0.34 + finePleat * 0.18;
    return raw * 0.5 + 0.5;
  }

  // Chromatic silk base color (used directly for prism dispersion inside 22px crystal bevels)
  vec3 sampleAmbientSilkBase(vec2 screenUv, vec2 viewport, float t, float intensity) {
    vec2 pos = screenUvToSilkPos(screenUv, viewport);
    float h = evalAmbientSilkDrape(pos, t, intensity);

    vec3 deepFuchsia = vec3(0.860, 0.145, 0.555);    // #DB258E crisp deep rose-fuchsia crease
    vec3 vividHotPink = vec3(0.985, 0.305, 0.680);   // #FB4EAD luminous hot-pink satin body
    vec3 pastelSilk = vec3(1.000, 0.635, 0.840);     // #FFA2D6 creamy pastel-pink slope
    vec3 pearlBlush = vec3(1.000, 0.870, 0.948);     // #FFDEF2 pearlescent silk crest

    vec3 col = mix(deepFuchsia, vividHotPink, smoothstep(0.10, 0.42, h));
    col = mix(col, pastelSilk, smoothstep(0.40, 0.74, h));
    col = mix(col, pearlBlush, smoothstep(0.72, 0.95, h));
    return col;
  }

  // Exact 1:1 high-gloss pearl-pink liquid satin with crisp studio clearcoat reflections
  vec3 sampleAmbientLiquidSilk(vec2 screenUv, vec2 viewport, float t, float intensity) {
    vec2 pos = screenUvToSilkPos(screenUv, viewport);

    // Exact isotropic eps = 0.011 & normal gain 0.36 matching ViscousGlitterCrown
    float eps = 0.011;
    float hX1 = evalAmbientSilkDrape(pos - vec2(eps, 0.0), t, intensity);
    float hX2 = evalAmbientSilkDrape(pos + vec2(eps, 0.0), t, intensity);
    float hY1 = evalAmbientSilkDrape(pos - vec2(0.0, eps), t, intensity);
    float hY2 = evalAmbientSilkDrape(pos + vec2(0.0, eps), t, intensity);
    float hC = (hX1 + hX2 + hY1 + hY2) * 0.25;

    vec3 silkN = normalize(vec3(
      -(hX2 - hX1) * (0.36 / (2.0 * eps)),
      -(hY2 - hY1) * (0.36 / (2.0 * eps)),
      1.0
    ));

    // 1. Rich high-contrast rose-fuchsia to pearl-blush satin base
    vec3 deepFuchsia = vec3(0.845, 0.135, 0.545);    // #D7228B sharp fold-valley occlusion
    vec3 vividHotPink = vec3(0.985, 0.295, 0.675);   // #FB4BAC vibrant hot-pink satin body
    vec3 pastelSilk = vec3(1.000, 0.625, 0.835);     // #FF9FD5 luminous rose-pink mid-slope
    vec3 pearlBlush = vec3(1.000, 0.865, 0.945);     // #FFDDF1 silky pearlescent highlight base

    vec3 col = mix(deepFuchsia, vividHotPink, smoothstep(0.10, 0.42, hC));
    col = mix(col, pastelSilk, smoothstep(0.40, 0.74, hC));
    col = mix(col, pearlBlush, smoothstep(0.72, 0.95, hC));

    // Crisp dark-fuchsia contact crease along steep fold valleys so pleats separate sharply
    float slope = length(silkN.xy);
    float creaseOcclusion = smoothstep(0.28, 0.74, slope) * (1.0 - smoothstep(0.26, 0.68, hC));
    col = mix(col, vec3(0.790, 0.105, 0.495), creaseOcclusion * 0.56);

    // 2. Crisp wet studio clearcoat reflections gliding gently with continuous phase
    vec2 ambientTilt = vec2(sin(t * 0.21) * 0.22, cos(t * 0.17) * 0.18) * intensity;
    vec3 halfKey = normalize(vec3(0.26 + ambientTilt.x * 0.50, -0.44 - ambientTilt.y * 0.46, 0.86));
    float ndhKey = max(dot(silkN, halfKey), 0.0);
    float keySoft = pow(ndhKey, 8.0);
    float keySharp = smoothstep(0.28, 0.68, pow(ndhKey, 40.0));

    vec3 halfFill = normalize(vec3(-0.48 - ambientTilt.x * 0.38, 0.34 - ambientTilt.y * 0.36, 0.81));
    float ndhFill = max(dot(silkN, halfFill), 0.0);
    float fillSoft = pow(ndhFill, 10.0);
    float fillSharp = smoothstep(0.32, 0.72, pow(ndhFill, 48.0));

    // Razor-thin Fresnel wet clearcoat edge on steep upward-curving silk folds
    float fresnelEdge = pow(1.0 - clamp(silkN.z, 0.0, 1.0), 2.6) * smoothstep(0.36, 0.84, hC);

    col = mix(col, vec3(1.0, 0.90, 0.96), clamp(keySoft * 0.26 + fillSoft * 0.18 + fresnelEdge * 0.42, 0.0, 0.64));
    float wetRibbons = clamp(keySharp * 0.88 + fillSharp * 0.66, 0.0, 0.94);
    col = mix(col, vec3(1.0, 0.995, 1.0), wetRibbons);

    return clamp(col, 0.0, 1.0);
  }
`
