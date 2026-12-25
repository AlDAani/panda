# Third-party notices

Panda is MIT licensed (see [LICENSE](LICENSE)). It includes or uses third-party software under its own licences.

- Licence texts for bundled and statically linked code are in [app/resources/licenses](app/resources/licenses). The app carries them in `Contents/Resources/licenses`, with this file and Panda's own licence. The Windows app has them in `resources\licenses`, with the ones for what only it contains, from [app/resources/licenses-windows](app/resources/licenses-windows).
  - UI: Base UI, Motion, Hugeicons, Tailwind CSS (its base styles are in the app's stylesheet), and `@animate-ui/react` (MIT + Commons Clause, not covered by the MIT licence of this repository).
  - Speech and notes: whisper.cpp / ggml, and llama.cpp inside node-llama-cpp, both by the ggml authors under the same MIT text (`whisper.cpp-MIT.txt`).
  - Speech: Silero VAD, cpp-httplib, nlohmann/json.
  - Speech in the languages Cohere Transcribe reads: transcribe.cpp (MIT), with its TypeScript bindings and koffi (MIT).
  - Telling speakers apart: sherpa-onnx (Apache-2.0) and the ONNX Runtime inside its packages (MIT).
  - Taking the other side's voice off the microphone: webrtcaec3.js, built from WebRTC (BSD-3-Clause) and abseil-cpp (Apache-2.0).
  - Windows, audio recorder: libopus 1.3.1 (BSD-3-Clause).
  - Windows, helpers (`panda-audio.exe`, `panda-system.exe`, `panda-mcp.exe`): Rust's standard library and the crates they are built from, among them windows (Microsoft), winreg, serde_json and audiopus_sys. Their licences are collected from the very sources that were built, into `rust-crates.txt` in the app.
  - Windows, notes engine: the CUDA backends of node-llama-cpp contain NVIDIA's CUDA Runtime, under the NVIDIA CUDA Toolkit licence agreement (not covered by the MIT licence of this repository).
  - Windows, notes engine: Microsoft's Visual C++ runtime (`msvcp140.dll`, `vcruntime140.dll`, `vcruntime140_1.dll`), redistributed unchanged under the Visual Studio licence terms.
  - Windows, everyday words: Webster's Second International word list, as FreeBSD ships it (public domain).
  - Calendar links: ical.js (MPL-2.0), unchanged; its source is at [kewisch/ical.js](https://github.com/kewisch/ical.js).
- The JavaScript built into the app is listed in `LICENSES.txt`, generated at build time next to the renderer bundle (`out/renderer`) and the main-process bundle (`out/main`). Packages the app loads as they are, node-llama-cpp among them, keep their licence files in their own folders inside the app.

## Models

The app carries one small model, Silero VAD (voice detection, MIT). It downloads the others from their publishers' Hugging Face pages, and TitaNet from the sherpa-onnx project's GitHub releases; each keeps its own terms:

- Gemma 4 (E2B, E4B, 26B A4B), Qwen3 1.7B and gpt-oss (20B, 120B): Apache-2.0.
- Whisper (speech to text): MIT.
- Parakeet TDT 0.6B v3 (speech to text in the 25 languages it covers) by [NVIDIA](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3): CC BY 4.0. Panda downloads converted weights, the GGML q8_0 file from [ggml-org/parakeet-GGUF](https://huggingface.co/ggml-org/parakeet-GGUF), converted from NVIDIA's original and quantized to 8 bits. The credit and licence text are in [app/resources/licenses](app/resources/licenses/parakeet-tdt-0.6b-v3-CC-BY-4.0.txt).
- Cohere Transcribe 2 Nano (speech to text in the 13 languages Panda gives it) by [Cohere Labs](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano): Apache-2.0. Panda downloads converted weights, the GGUF Q8_0 file from [handy-computer/cohere-transcribe-2.0-nano-gguf](https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf), converted from Cohere's original and quantized to 8 bits.
- TitaNet Large (telling speakers apart by voice) by [NVIDIA](https://huggingface.co/nvidia/speakerverification_en_titanet_large): CC BY 4.0. Panda downloads converted weights, the ONNX file from the [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) project's speaker models, converted from NVIDIA's original. The credit and licence text are in [app/resources/licenses](app/resources/licenses/titanet-large-CC-BY-4.0.txt).
- EmbeddingGemma 300M: provided under and subject to the [Gemma Terms of Use](https://ai.google.dev/gemma/terms).
