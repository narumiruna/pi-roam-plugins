# 3D Model Viewer

Inspect 3D models beside your Pi Roam conversation without leaving the session or uploading them to another service.

## Quick start

From the repository root, run `npm ci` and `pi-roam plugin install ./packages/model-viewer`. Choose **Apply** if prompted.

1. In a session, click a model path in chat or choose **+ → Files** and open the file. The preview opens beside the conversation on desktop.
2. Drag to rotate, scroll or pinch to zoom, and right-drag or drag with two fingers to pan.
3. Toggle **Wireframe** to see the mesh. Choose **Reset view** to fit the whole model again.

## Supported files

Open a self-contained `.glb` or `.gltf` (glTF 2.0), `.obj` geometry, or a binary or ASCII `.stl`. Use a browser with WebGL 2. Previews show a static pose and are limited to 64 MiB. For OBJ and glTF, use the viewer menu in the footer to switch to source text.

Pi Roam grants access to the selected file only. The viewer does not follow links to other files, `.mtl` materials or remote textures. For a model spread across multiple files, export a single GLB with embedded textures and no mesh compression.
