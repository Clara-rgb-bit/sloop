# 3D Asset Attribution & Licenses

All 3D models, animations, and decoders bundled under `public/models/` and `public/draco/` are self-hosted open-source assets compressed offline with Draco geometry compression and WebP textures.

## Furniture & Office Props (`public/models/furniture/`)

| File | Asset | Source | License |
| --- | --- | --- | --- |
| `glam-velvet-sofa.glb` | GlamVelvetSofa | https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/GlamVelvetSofa | CC-BY 4.0 (Wayfair / Khronos Group) |
| `sheen-chair.glb` | SheenChair | https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SheenChair | CC0 1.0 Universal (Wayfair / Khronos Group) |
| `potted-plant.glb` | Plant | https://github.com/pmndrs/market-assets/tree/main/files/models/plant | CC0 1.0 Universal (saravieira / pmndrs) |
| `coffee-mug.glb` | Mug | https://github.com/pmndrs/market-assets/tree/main/files/models/mug | CC0 1.0 Universal (saravieira / pmndrs) |
| `mech-keyboard.glb` | Mechanical Keyboard Tenkeyless | https://github.com/pmndrs/market-assets/tree/main/files/models/mechanical-keyboard-tenkeyless | CC-BY 4.0 (NotDaisuke / pmndrs) |

## Shared Humanoid Animation Library (`public/models/animations/`)

| File | Asset | Source | License |
| --- | --- | --- | --- |
| `office-anims.glb` | Universal Animation Library (10 trimmed core office clips) | https://github.com/J-Ponzo/gltf-universal-animation-library | CC0 1.0 Universal (Quaternius / J-Ponzo) |

## Flagship VRM Characters (`public/models/characters/`)

| File | Base Asset | Source | License |
| --- | --- | --- | --- |
| `clara.vrm` | VRoid Studio Official Sample `AvatarSample_A` (custom-styled blazer/skirt/heels & WebP/Draco optimized) | https://github.com/madjin/vrm-samples/blob/master/vroid/stable/AvatarSample_A.vrm | VRoid Sample Model Conditions of Use (pixiv Inc., free to alter & redistribute: https://vroid.pixiv.help/hc/en-us/articles/4402394424089) |
| `dev-lead.vrm` | VRoid Studio Official Sample `AvatarSample_C` (custom-styled tech-lead jacket/trousers & WebP/Draco optimized) | https://github.com/madjin/vrm-samples/blob/master/vroid/stable/AvatarSample_C.vrm | VRoid Sample Model Conditions of Use (pixiv Inc., free to alter & redistribute: https://vroid.pixiv.help/hc/en-us/articles/4402394424089) |

## Draco Decoder (`public/draco/`)

| Files | Source | License |
| --- | --- | --- |
| `draco_decoder.wasm`, `draco_wasm_wrapper.js`, `draco_decoder.js` | `three` (`examples/jsm/libs/draco/gltf/`) / Google Draco | Apache-2.0 / MIT |
