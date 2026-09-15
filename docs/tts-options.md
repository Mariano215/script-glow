# Local and low-cost TTS options

Checked official sources September 14, 2026. Recommendation for Script Glow: benchmark Kokoro-82M for stock partner voices; retain Chatterbox Turbo for the existing preferred actor voice clone. Cache every generated line. No alternative engine was installed or substituted during this comparison.

| Option | Cost | Fit and limits |
| --- | --- | --- |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | No per-character API fee; local compute cost | Small Apache-2.0 model, 54 stock voices. [Official Windows setup](https://github.com/hexgrad/kokoro#windows-installation); CPU/CUDA. Best first local candidate for partner voices. No official instant-clone pipeline equivalent to the preferred actor voice. |
| [Piper](https://github.com/OHF-Voice/piper1-gpl) | No per-character API fee; local compute cost | CPU-oriented ONNX, Windows x64 wheels. GPL-3.0 engine; individual voice licenses differ. Custom voices require training. Useful lightweight fallback. |
| [Amazon Polly](https://aws.amazon.com/polly/pricing/) | Standard $4 / million characters; Neural $16 / million | Cheap hosted stock voices. 100,000 characters costs about $0.40 Standard or $1.60 Neural, before applicable tax/other AWS charges. Script text leaves this machine. |
| [Deepgram Aura](https://deepgram.com/pricing) | Aura-1 $15 / million characters; Aura-2 $30 / million | Hosted stock voices with streaming/conversation focus. 100,000 characters: $1.50 or $3.00. Script text leaves this machine. |

Fastest is not established without a same-machine benchmark. Vendor latency numbers use different hardware and workloads. Kokoro is the first candidate to benchmark here, not a measured winner. The current Chatterbox clone remains useful even if a faster stock engine handles the other roles.

[Supertonic](https://github.com/supertone-oss-archive/supertonic) has small local ONNX models, but the official repository was archived September 9, 2026 and says development/support ended. It is not the recommended first new dependency.

Next benchmark should use identical short/long dialogue on this Windows machine, measuring cold load, warm generation, intelligibility, and repeated-line cache hits. Install the selected engine only as a deliberate next implementation step.
