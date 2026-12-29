import * as THREE from "three";

/** How the strands behave, with the same meaning as in Unreal's hair material. */
const LOOK = { roughness: 0.38, shift: 0.035, scatter: 0.85, specular: 1 };
const THICKNESS = 14; // how quickly light fades on its way through her hair, per metre

/**
 * Lights hair the way Unreal does, from what Brian Karis of Epic published in "Physically Based Hair Shading in Unreal"
 * (SIGGRAPH 2016). A strand is a tinted glass tube, so light reaches the eye along three paths: R reflects off the surface and
 * stays white, TT passes through and glows when lit from behind, TRT bounces off the back and gives a second, coloured shine.
 * Light that wanders from strand to strand is added as a soft glow. All of it follows the direction of the strands, which
 * tools/avatar stores in the normal map. Unreal takes the hair's shadow on itself from shadow maps. Here it is the way the light
 * has to travel through an egg shape around her hair.
 */
export function lightHair(root: THREE.Object3D) {
  const head = root.getObjectByName("Head");
  root.traverse((part) => {
    if (!head || !(part instanceof THREE.SkinnedMesh) || !part.material.userData.strands) return;
    const bone = part.skeleton.bones.indexOf(head as THREE.Bone);
    if (bone < 0) return;
    part.geometry.computeTangents();
    const egg = around(part, bone);
    const intoEgg = { value: new THREE.Matrix4() };
    const material = part.material;
    // Soft edges without sorting: half of the fading comes from covering fewer samples of a pixel, half from blending.
    Object.assign(material, { alphaToCoverage: true, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    part.renderOrder = 1; // after her skin, which shows between strands
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { intoEgg, strandLook: { value: new THREE.Vector4(LOOK.roughness, LOOK.shift, LOOK.scatter, LOOK.specular) } });
      shader.fragmentShader = [
        ["#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n${HAIR}`],
        ["#include <alphatest_fragment>", ALPHA],
        ["#include <normal_fragment_maps>", STRAND],
      ].reduce((code, [from, to]) => code.replace(from, to), shader.fragmentShader);
    };
    material.needsUpdate = true;
    part.onBeforeRender = (_renderer, _scene, camera) => {
      intoEgg.value.multiplyMatrices(head.matrixWorld, egg).premultiply(camera.matrixWorldInverse).invert();
    };
  });
}

/** An egg around the hair, as seen from her head: it turns a ball with radius 1 into the egg. */
function around(mesh: THREE.SkinnedMesh, bone: number): THREE.Matrix4 {
  const toHead = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[bone], mesh.bindMatrix);
  const { position } = mesh.geometry.attributes;
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let v = 0; v < position.count; v++) box.expandByPoint(point.fromBufferAttribute(position, v).applyMatrix4(toHead));
  const middle = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  return new THREE.Matrix4().makeScale(half.x * 0.94, half.y, half.z * 0.94).setPosition(middle);
}

// Far away, thin strands blend into gaps. Without this they would vanish.
const ALPHA = `
  {
    vec2 texel = vMapUv * vec2(textureSize(map, 0));
    float far = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
    diffuseColor.a = clamp(diffuseColor.a * (1.3 + far * 0.35), 0.0, 1.0);
    if (diffuseColor.a < 0.06) discard;
    diffuseColor.a = sqrt(diffuseColor.a);
  }`;

// The direction of the strand, from root to tip. Its "normal" is the side that faces the viewer.
const STRAND = `
  vec3 strandIn = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
  gap = clamp(sampledDiffuseColor.g * 1.7, 0.12, 1.25);
  strand = normalize(normalize(vTangent) * strandIn.x - normalize(vBitangent) * strandIn.y + normalize(vNormal) * strandIn.z);
  {
    vec3 toEye = normalize(vViewPosition);
    normal = normalize(toEye - strand * dot(toEye, strand) + 1e-5);
  }`;

const HAIR = `
  uniform mat4 intoEgg;
  uniform vec4 strandLook;
  vec3 strand;
  float gap; // strands that lie deeper get less light, and each one shines a little differently

  float lobe(float width, float x) { return exp(-0.5 * x * x / (width * width)) / (2.5066 * width); }
  float bounce(float x) { float f0 = 0.04652; return f0 + (1.0 - f0) * pow(1.0 - x, 5.0); }

  /** How much light is left after its way through the hair. */
  float throughHair(vec3 at, vec3 toLight) {
    vec3 p = (intoEgg * vec4(at, 1.0)).xyz, d = mat3(intoEgg) * toLight;
    float a = dot(d, d), b = dot(p, d), c = dot(p, p) - 1.0;
    float root = b * b - a * c;
    if (root <= 0.0) return 1.0;
    root = sqrt(root);
    float way = max(0.0, (root - b) / a) - max(0.0, (-root - b) / a);
    return exp(-${THICKNESS.toFixed(1)} * way);
  }

  /** The three paths through a strand, and the glow of its neighbours. \`soft\` stands for a wide light, \`behind\` for light from the far side. */
  vec3 hairLight(vec3 tint, vec3 toLight, vec3 toEye, float lit, float behind, float soft) {
    float rough = clamp(strandLook.x, 0.08, 1.0), shift = strandLook.y;
    float VoL = dot(toEye, toLight), sinL = clamp(dot(strand, toLight), -1.0, 1.0), sinV = clamp(dot(strand, toEye), -1.0, 1.0);
    float cosD = max(cos(0.5 * abs(asin(sinV) - asin(sinL))), 0.05);
    vec3 acrossL = toLight - sinL * strand, acrossV = toEye - sinV * strand;
    float cosPhi = dot(acrossL, acrossV) * inversesqrt(dot(acrossL, acrossL) * dot(acrossV, acrossV) + 1e-4);
    float cosHalf = sqrt(clamp(0.5 + 0.5 * cosPhi, 0.0, 1.0));
    float wide = rough * rough + soft, sum = sinL + sinV;

    float r = lobe(wide * 1.41421 * max(cosHalf, 0.1), sum + 2.0 * shift) * 0.25 * cosHalf * bounce(sqrt(clamp(0.5 + 0.5 * VoL, 0.0, 1.0)));
    vec3 light = vec3(r * strandLook.w * (soft > 0.0 ? 0.5 : 1.0)) /* a wide light would lay a grey film over her hair */ * mix(1.0, behind, clamp(-VoL, 0.0, 1.0));

    float bend = 1.0 / (1.19 / cosD + 0.36 * cosD);
    float h = cosHalf * (1.0 + bend * (0.6 - 0.8 * cosPhi));
    float f = bounce(cosD * sqrt(clamp(1.0 - h * h, 0.0, 1.0)));
    light += lobe(wide * 0.5, sum - shift) * exp(-3.65 * cosPhi - 3.98) * (1.0 - f) * (1.0 - f)
      * pow(tint, vec3(0.5 * sqrt(max(0.0, 1.0 - h * h * bend * bend)) / cosD)) * behind;

    f = bounce(cosD * 0.5);
    light += lobe(wide * 2.0, sum - 4.0 * shift) * exp(17.0 * cosPhi - 16.78) * (1.0 - f) * (1.0 - f) * f * pow(tint, vec3(0.8 / cosD));

    vec3 side = normalize(toEye - strand * sinV + 1e-5);
    float grey = max(dot(tint, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
    light += pow(tint, vec3(0.55)) * (dot(side, toLight) + 1.0) / (4.0 * PI) * pow(tint / grey, vec3(0.6 * (1.0 - lit))) * strandLook.z;
    return max(light, 0.0);
  }

  void RE_Direct_Hair(const in IncidentLight directLight, const in vec3 at, const in vec3 normal, const in vec3 toEye, const in vec3 clearcoat, const in PhysicalMaterial material, inout ReflectedLight reflected) {
    float lit = throughHair(at, directLight.direction);
    reflected.directSpecular += directLight.color * lit * gap * hairLight(material.diffuseColor, directLight.direction, toEye, lit, lit, 0.0);
  }
  void RE_IndirectDiffuse_Hair(const in vec3 irradiance, const in vec3 at, const in vec3 normal, const in vec3 toEye, const in vec3 clearcoat, const in PhysicalMaterial material, inout ReflectedLight reflected) {
    float open = throughHair(at, normal);
    reflected.indirectDiffuse += 2.0 * irradiance * gap * mix(0.22, 1.0, open) * hairLight(material.diffuseColor, normal, toEye, open, 0.0, 0.2);
  }
  void RE_IndirectSpecular_Hair(const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 at, const in vec3 normal, const in vec3 toEye, const in vec3 clearcoat, const in PhysicalMaterial material, inout ReflectedLight reflected) {
    RE_IndirectDiffuse_Hair(irradiance, at, normal, toEye, clearcoat, material, reflected);
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Hair
  #undef RE_IndirectDiffuse
  #define RE_IndirectDiffuse RE_IndirectDiffuse_Hair
  #undef RE_IndirectSpecular
  #define RE_IndirectSpecular RE_IndirectSpecular_Hair
`;
