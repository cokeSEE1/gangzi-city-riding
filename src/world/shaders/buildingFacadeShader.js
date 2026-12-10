import * as THREE from 'three';

/**
 * 成都建筑自适应世界尺度立面着色器（适配 Three.js r169）
 * 1. 从 instanceMatrix 提取每栋楼真实宽高深 (instScale)，按固定开间与层高做整数倍平铺，
 *    彻底解决 BoxGeometry(1,1,1) 非均匀缩放导致的窗户拉伸/压扁。
 * 2. 通过法线识别屋顶 (abs(normal.y) > 0.5)，自动屏蔽窗户纹理与夜灯自发光。
 * 3. 在底层 groundHeight 范围自动压稳为商业裙房/勒脚带，增强建筑落地感。
 */
export function createBuildingFacadeMaterial({
  map,
  emissiveMap = null,
  bayWidth = 3.2,
  floorHeight = 3.4,
  groundHeight = 3.8,
  roofColor = 0xcbd5e1,
  plinthColor = 0x475569,
  roughness = 0.65,
  metalness = 0.15,
  cacheKey = 'chengdu-facade-v1',
} = {}) {
  if (map) {
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
  }
  if (emissiveMap) {
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.RepeatWrapping;
  }

  const mat = new THREE.MeshStandardMaterial({
    map,
    emissive: emissiveMap ? new THREE.Color(0xffffff) : new THREE.Color(0x000000),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness,
    metalness,
  });

  mat.customProgramCacheKey = () => cacheKey;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBayWidth = { value: bayWidth };
    shader.uniforms.uFloorHeight = { value: floorHeight };
    shader.uniforms.uGroundHeight = { value: groundHeight };
    shader.uniforms.uRoofColor = { value: new THREE.Color(roofColor) };
    shader.uniforms.uPlinthColor = { value: new THREE.Color(plinthColor) };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uBayWidth;
        uniform float uFloorHeight;
        varying float vIsRoof;
        varying float vLocalHeight;
        `
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vec3 instScale = vec3(1.0);
        #ifdef USE_INSTANCING
          instScale = vec3(
            length(instanceMatrix[0].xyz),
            length(instanceMatrix[1].xyz),
            length(instanceMatrix[2].xyz)
          );
        #endif

        vec3 absN = abs(normal);
        vIsRoof = step(0.5, absN.y);
        vLocalHeight = uv.y * instScale.y;

        if (vIsRoof < 0.5) {
          float faceW = absN.x > 0.5 ? instScale.z : instScale.x;
          float faceH = instScale.y;
          float tilesX = max(1.0, floor(faceW / uBayWidth + 0.5));
          float tilesY = max(1.0, floor(faceH / uFloorHeight + 0.5));
          vec2 tiledUv = vec2(uv.x * tilesX, uv.y * tilesY);

          #ifdef USE_MAP
            vMapUv = tiledUv;
          #endif
          #ifdef USE_EMISSIVEMAP
            vEmissiveMapUv = tiledUv;
          #endif
        }
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uGroundHeight;
        uniform vec3 uRoofColor;
        uniform vec3 uPlinthColor;
        varying float vIsRoof;
        varying float vLocalHeight;
        `
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if (vIsRoof > 0.5) {
          diffuseColor.rgb = uRoofColor;
        } else if (vLocalHeight < uGroundHeight) {
          diffuseColor.rgb = mix(uPlinthColor, diffuseColor.rgb * 0.72, 0.42);
        }
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vIsRoof > 0.5) {
          totalEmissiveRadiance = vec3(0.0);
        }
        `
      );
  };

  return mat;
}

/**
 * 成都竖向店招图集材质（4×4 图集，通过 InstancedBufferAttribute 'aTileOffset' 单 Draw Call 切换 16 种店招）
 */
export function createAtlasSignMaterial(map, emissiveMap) {
  const mat = new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap,
    emissiveIntensity: 0.28,
    roughness: 0.45,
    metalness: 0.1,
  });

  mat.customProgramCacheKey = () => 'chengdu-atlas-sign-v1';

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aTileOffset;
        `
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vec2 atlasUv = uv * 0.25 + aTileOffset;
        #ifdef USE_MAP
          vMapUv = atlasUv;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv = atlasUv;
        #endif
        `
      );
  };

  return mat;
}
