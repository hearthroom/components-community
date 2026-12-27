# Three.js model loader integration

Use the locked `three@0.187.0`. No second runtime dependency. The source entry imports `GLTFLoader` from Three's addons. Bundle the addon and its helpers with the main entry. Bind **only the exact module specifier** `three` to the adapter's THREE namespace. esbuild's `external: ['three']` also excludes subpaths and leaves a bare addon import. Use an exact-match resolver instead. Check the returned root against `ctx.THREE.Object3D` in the built module.

## Build and delivery

Run `await buildDecoders(esbuild, absoluteDecoderOutputDirectory)` from `src/model/build.mjs` in the Node build, using esbuild 0.28.2 as tested. The caller owns the output directory, catalog and notices. Only the following four files belong under `dist/decoders/`. Register each under its own asset key. Resolve `ctx.decoderURL(filename)` synchronously through the asset manifest. ES modules require JavaScript MIME and CORS. Serve the packaged binaries unchanged. No runtime CDN, import map for addons, or guessed sibling paths.

| Output | Source in three/examples/jsm | License and credit |
|---|---|---|
| Main bundle, GLTFLoader and helpers | loaders/GLTFLoader.js and imported utilities | [MIT, Three.js authors](https://github.com/mrdoob/three.js/blob/r187/LICENSE) |
| meshopt_decoder.module.js | libs/meshopt_decoder.module.js, meshoptimizer 1.1 | [MIT, Arseny Kapoulkine](https://github.com/zeux/meshoptimizer/blob/master/LICENSE.md) |
| ktx2.mjs | loaders/KTX2Loader.js, utilities, math, libs/ktx-parse.module.js, libs/zstddec.module.js | MIT, Three.js authors and [KTX-Parse](https://github.com/donmccurdy/KTX-Parse/blob/main/LICENSE) and [zstddec](https://github.com/donmccurdy/zstddec-wasm/blob/main/LICENSE) by Don McCurdy. The embedded Zstandard decoder also carries the BSD-3-Clause terms in the zstddec license. |
| basis_transcoder.js, basis_transcoder.wasm | libs/basis/ | [Apache-2.0, Basis Universal](https://github.com/BinomialLLC/basis_universal/blob/master/LICENSE) |

Include each upstream license text, copyright and applicable notices in the distribution. Record the combined MIT and BSD terms for ktx2.mjs. The generated KTX2 module wraps the loader in per-load factories. The KTX2 build also decodes the embedded Zstd WASM bytes directly in memory instead of requesting a data URL. The final build runs `includeNotices` on fresh outputs. It adds full notices to each script and appends a non-executable `license` custom section to the Basis WASM file. It also generates `dist/THIRD-PARTY-LICENSES.mjs`, explicitly included in the installation manifest. This empty module carries the full notice in a comment, since a bare LICENSE file fails the card media manifest. It is never imported at runtime. The community packer accepts one SPDX ID per file. For ktx2.mjs the manifest identifies BSD-3-Clause for the embedded Zstandard decoder. The header and notice file include both MIT and BSD-3-Clause.

The build keeps local copies of the [Three.js](https://github.com/mrdoob/three.js/blob/r187/LICENSE) and [meshoptimizer](https://github.com/zeux/meshoptimizer/blob/v1.1/LICENSE.md) licenses. The zstddec 0.3.4 license starts with the same MIT text as ktx-parse 2.0.0 and includes the Zstandard BSD terms. The Apache terms come from Basis with its completed appendix. Attribution follows the [Basis transcoder header](https://github.com/BinomialLLC/basis_universal/blob/master/transcoder/basisu_transcoder.cpp).

Recheck the source, license texts, factory integration and browser behavior whenever upgrading Three.

## Calls

The loader rejects Draco declarations and primitives before selecting a decoder. Re-export with EXT_meshopt_compression or uncompressed geometry.

- `await loadModel(ctx, key, signal)` returns `{root, warnings, dispose}`. A nonzero optional transmission is disabled and produces `{code:'TRANSMISSION_DISABLED', key}`. Required transmission or any unsupported required extension rejects with `UNSUPPORTED_EXTENSION`.
- `await loadKTX2(ctx, key, signal)` returns `{texture, dispose}` for standalone KTX2 checks. Both calls expect a live renderer and the same THREE instance as the engine. Failures have `code` and `key`. Check `ctx.active()` again before attaching to a world.
- Abort the signal on exit, including while mounting. Dispose the returned handle when replacing the asset. Repeated disposal is safe. A cancelled browser module import or bitmap operation may finish internally. Late results are discarded. Never pass the adapter's renderer or shared atlas to the loader for disposal.
- Exercise ordinary GLB, meshopt + Basis, native blocks, Zstd and cancellation in the built entry. Verify worker termination, bitmap closure, object URL revocation and the absence of decoder requests for a plain GLB. Run `node --test components/three-assets/test/model/*.test.mjs` for source tests.
