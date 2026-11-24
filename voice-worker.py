# Persistent low-latency Voice Worker for Katman Smart Assistant
# - Auto-detects NVIDIA CUDA GPU (RTX 3060 etc.) via CTranslate2 for ~0.2-0.5s Faster-Whisper STT
# - Graceful CPU int8 fallback when CUDA is unavailable
# - Fixed language="tr" (skips language detection overhead)
# - Zero-disk in-memory AsyncIO Microsoft Edge-TTS streaming
import asyncio
import base64
import importlib.util
import io
import json
import os
import re
import sys
import threading
import traceback
import wave

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

# Antivirus HTTPS scanning (AVG/Avast/Kaspersky) re-signs TLS with a root that exists only
# in the Windows store, not in certifi; edge_tts builds its SSL context at import time.
try:
    import truststore

    truststore.inject_into_ssl()
except Exception:
    pass

_cuda_libraries = []


def _register_cuda_dlls():
    """Register pip-installed nvidia cublas/cudnn DLL directories on Windows."""
    if sys.platform != "win32":
        return
    site_nvidia = os.path.join(sys.prefix, "Lib", "site-packages", "nvidia")
    if not os.path.isdir(site_nvidia):
        return
    added = []
    for sub in ("cublas", "cudnn", "cuda_nvrtc", "cuda_runtime"):
        bin_dir = os.path.join(site_nvidia, sub, "bin")
        if os.path.isdir(bin_dir):
            try:
                _cuda_libraries.append(os.add_dll_directory(bin_dir))
            except Exception:
                pass
            added.append(bin_dir)
    if added:
        os.environ["PATH"] = os.pathsep.join(added) + os.pathsep + os.environ.get("PATH", "")


_register_cuda_dlls()

_whisper_backend = None  # "faster" | "openai"
_whisper_device = "cpu"
_whisper_model = None
_whisper_model_name = None
_whisper_warmed = None
_whisper_thread_lock = threading.Lock()
_whisper_async_lock = None
_ema_model = None
_ema_warmed = False
_ema_lock = threading.Lock()
_ema_warm_lock = threading.Lock()
_antalia_model = None
_antalia_warmed = False
_antalia_lock = threading.Lock()
_antalia_warm_lock = threading.Lock()
_piper_models = {}
_piper_lock = threading.Lock()
_synthesis = {}

# Whisper mascot wake listener state
_wake_lock = threading.Lock()
_wake_stop_event = None
_wake_thread = None


def _has_openwakeword():
    return importlib.util.find_spec("openwakeword") is not None


def _has_sounddevice():
    return importlib.util.find_spec("sounddevice") is not None


def _has_docx():
    return importlib.util.find_spec("docx") is not None


def _list_input_mics():
    if not _has_sounddevice():
        return []
    try:
        import sounddevice as sd

        default_in = None
        try:
            d_in = sd.default.device[0] if isinstance(sd.default.device, (list, tuple)) else sd.default.device
            if isinstance(d_in, int) and d_in >= 0:
                default_in = d_in
        except Exception:
            pass
        out = []
        seen = set()
        for idx, dev in enumerate(sd.query_devices()):
            if int(dev.get("max_input_channels") or 0) <= 0:
                continue
            name = str(dev.get("name") or f"Mikrofon #{idx}").strip()
            if name in seen:
                continue
            seen.add(name)
            out.append({"index": idx, "name": name, "isDefault": idx == default_in})
        return out
    except Exception:
        return []


def _normalize_tr_wake(text):
    s = str(text or "").replace("İ", "i").replace("I", "ı").lower().replace("\u0307", "").strip()
    for ch in ".,!?;:\"'`()[]{}«»“”’‘-–—":
        s = s.replace(ch, " ")
    return re.sub(r"\s+", " ", s).strip()


_WAKE_PREFIX_ALIASES = {
    "hey": ("hey", "heyy", "heyyy", "ey", "eyy", "he"),
    "uyan": ("uyan", "uyann", "uyannn"),
}


def _matches_wake_text(text, phrases, aliases):
    words = _normalize_tr_wake(text).split()
    alias_set = {_normalize_tr_wake(a) for a in (aliases or []) if _normalize_tr_wake(a)}
    canonical = {}
    for phrase in (phrases or []):
        parts = _normalize_tr_wake(phrase).split()
        if not parts:
            continue
        p0 = parts[0]
        for p_al in _WAKE_PREFIX_ALIASES.get(p0, (p0,)):
            canonical[p_al] = phrase
    for i, w in enumerate(words):
        for p_al, canon_phrase in canonical.items():
            if w.startswith(p_al) and w[len(p_al):] in alias_set:
                return canon_phrase
        if w in canonical and i + 1 < len(words):
            if words[i + 1] in alias_set:
                return canonical[w]
            if i + 2 < len(words) and (words[i + 1] + words[i + 2]) in alias_set:
                return canonical[w]
    return ""


def _stop_wake_listener():
    global _wake_stop_event, _wake_thread
    with _wake_lock:
        ev = _wake_stop_event
        th = _wake_thread
        _wake_stop_event = None
        _wake_thread = None
    if ev is not None:
        ev.set()
    if th is not None and th.is_alive() and th is not threading.current_thread():
        try:
            th.join(timeout=1.5)
        except Exception:
            pass


def _wake_loop(stop_ev, cfg):
    import time
    import numpy as np
    import sounddevice as sd

    mic_index = cfg.get("micIndex")
    if mic_index == "" or mic_index is False:
        mic_index = None
    elif mic_index is not None:
        try:
            mic_index = int(mic_index)
        except Exception:
            mic_index = None

    phrases = list(cfg.get("phrases") or [])
    aliases = list(cfg.get("aliases") or [])
    whisper_model = str(cfg.get("whisperModel") or "base")
    initial_prompt = (", ".join(phrases) + ".") if phrases else None

    use_whisper = _has_faster_whisper() or _has_openai_whisper()
    if not use_whisper:
        _emit({"event": "wake_status", "listening": False, "error": "Türkçe uyandırma için yerel Whisper bulunamadı."})
        return
    sample_rate = 16000
    input_rate = sample_rate
    ring_len = int(2.8 * sample_rate)
    overlap_len = int(0.45 * sample_rate)
    ring = np.zeros(ring_len, dtype=np.float32)
    ring_lock = threading.Lock()
    triggered = {"done": False}
    first_voice = last_voice = 0.0
    noise_floor = 0.004
    speech_frames = 0

    def on_audio(indata, frames, t, status):
        nonlocal ring, first_voice, last_voice, noise_floor, speech_frames
        if stop_ev.is_set() or triggered["done"]:
            return
        chunk_i16 = indata[:, 0]
        if input_rate != sample_rate and chunk_i16.size > 1:
            out_len = max(1, round(chunk_i16.size * sample_rate / input_rate))
            positions = np.linspace(0, chunk_i16.size - 1, out_len)
            chunk_i16 = np.interp(positions, np.arange(chunk_i16.size), chunk_i16).astype(np.int16)
        f32 = chunk_i16.astype(np.float32) / 32768.0
        rms = float(np.sqrt(np.mean(f32 * f32))) if f32.size else 0.0
        with ring_lock:
            ring = np.concatenate([ring, f32])[-ring_len:]
            thresh = max(0.0055, noise_floor * 2.3)
            if rms >= thresh:
                speech_frames += 1
                if speech_frames >= 2:
                    last_voice = time.monotonic()
                    first_voice = first_voice or last_voice
            else:
                noise_floor = max(0.0018, min(0.025, noise_floor * 0.94 + rms * 0.06))
                if not first_voice:
                    speech_frames = max(0, speech_frames - 1)

    try:
        try:
            sd.check_input_settings(device=mic_index, channels=1, dtype="int16", samplerate=sample_rate)
        except sd.PortAudioError:
            input_rate = int(sd.query_devices(mic_index, "input")["default_samplerate"])
        block_size = round(input_rate * 0.08)
        with sd.InputStream(
            samplerate=input_rate,
            channels=1,
            dtype="int16",
            device=mic_index,
            blocksize=block_size,
            callback=on_audio,
        ):
            if stop_ev.is_set():
                return
            _emit({
                "event": "wake_status", "listening": True, "micIndex": mic_index,
            })
            # Modeli beklemeden önceden belleğe yükle ki ilk uyandırma cümlesinde gecikme olmasın
            try:
                _load_whisper(whisper_model)
            except Exception:
                pass

            while not stop_ev.is_set() and not triggered["done"]:
                sd.sleep(90)
                if stop_ev.is_set() or triggered["done"]:
                    continue
                now = time.monotonic()
                with ring_lock:
                    if not first_voice:
                        continue
                    spoken_dur = last_voice - first_voice
                    silent_dur = now - last_voice
                    if silent_dur < 0.45 and (now - first_voice) < 2.5:
                        continue
                    if spoken_dur < 0.16 and (now - first_voice) < 0.35:
                        first_voice = last_voice = 0.0
                        speech_frames = 0
                        continue
                    clip = ring.copy()
                    # Kuyruk örtüşmesini koru; konuşma ortasında sıfırlama yapma
                    if overlap_len < ring_len:
                        ring[:-overlap_len] = 0.0
                    first_voice = last_voice = 0.0
                    speech_frames = 0
                try:
                    backend, _dev, model = _load_whisper(whisper_model)
                    if backend == "faster":
                        with _whisper_thread_lock:
                            segs, _info = model.transcribe(
                                clip,
                                language="tr",
                                initial_prompt=initial_prompt,
                                beam_size=1,
                                best_of=1,
                                temperature=0.0,
                                condition_on_previous_text=False,
                                vad_filter=False,
                                without_timestamps=True,
                            )
                            seg_list = list(segs)
                        txt = " ".join(str(s.text or "").strip() for s in seg_list).strip()
                        probs = [float(getattr(s, "no_speech_prob", 0.0)) for s in seg_list]
                        txt = _clean_whisper_text(txt, probs)
                    else:
                        with _whisper_thread_lock:
                            result = model.transcribe(
                                clip,
                                language="tr",
                                initial_prompt=initial_prompt,
                                fp16=_dev == "cuda",
                                condition_on_previous_text=False,
                            )
                        txt = _clean_whisper_text(result.get("text"))
                    if not txt:
                        continue
                    matched = _matches_wake_text(txt, phrases, aliases)
                    if matched and not triggered["done"] and not stop_ev.is_set():
                        triggered["done"] = True
                        stop_ev.set()
                        _emit({
                            "event": "wake",
                            "source": "whisper",
                            "phrase": matched,
                            "transcript": txt,
                        })
                        break
                    if not stop_ev.is_set():
                        _emit({"event": "wake_heard", "text": txt[:60]})
                except Exception as exc:
                    if not stop_ev.is_set():
                        _emit({"event": "wake_status", "listening": False, "error": str(exc)})
                    return
    except Exception as exc:
        if not stop_ev.is_set():
            _emit({"event": "wake_status", "listening": False, "error": str(exc)})
        return

    if triggered["done"]:
        _emit({"event": "wake_status", "listening": False})


def _start_wake_listener(cfg):
    global _wake_stop_event, _wake_thread
    if not _has_sounddevice():
        raise RuntimeError("sounddevice paketi kurulu değil.")
    _stop_wake_listener()
    stop_ev = threading.Event()
    th = threading.Thread(target=_wake_loop, args=(stop_ev, cfg), daemon=True)
    with _wake_lock:
        _wake_stop_event = stop_ev
        _wake_thread = th
    th.start()
    return {"starting": True}


def _make_docx_file(out_path, title, paragraphs):
    from docx import Document

    doc = Document()
    if title:
        doc.add_heading(str(title), 0)
    for par in paragraphs or []:
        t = str(par or "").strip()
        if t:
            doc.add_paragraph(t)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    doc.save(out_path)
    return out_path

# Known Turkish Whisper hallucinations emitted on near-silent clips
_HALLUCINATION_RE = re.compile(
    r"^(?:"
    r"altyazı\s*m\.?\s*k\.?|"
    r"izlediğiniz\s+için\s+teşekkür(?:ler| ederim)\.?|"
    r"abone\s+olmayı\s+unutmayın\.?|"
    r"beğenmeyi\s+unutmayın\.?|"
    r"teşekkür\s+ederim\.?|"
    r"teşekkürler\.?|"
    r"müzik|"
    r"alkış|"
    r"\.+|"
    r"[\s.,!?;:\-–—]+)$",
    re.IGNORECASE | re.UNICODE,
)


def _has_faster_whisper():
    return importlib.util.find_spec("faster_whisper") is not None


def _has_openai_whisper():
    return importlib.util.find_spec("whisper") is not None


def _has_cuda_for_ct2():
    try:
        import ctranslate2

        return ctranslate2.get_cuda_device_count() > 0
    except Exception:
        return False


def _load_whisper(model_name="base"):
    global _whisper_backend, _whisper_device, _whisper_model, _whisper_model_name
    target = model_name or "base"
    with _whisper_thread_lock:
        if _whisper_model is not None and _whisper_model_name == target:
            return _whisper_backend, _whisper_device, _whisper_model
        if _has_faster_whisper():
            from faster_whisper import WhisperModel
            from faster_whisper.utils import download_model
            from huggingface_hub.errors import LocalEntryNotFoundError

            try:
                model_path = download_model(target, local_files_only=True)
            except LocalEntryNotFoundError:
                model_path = download_model(target)

            if _has_cuda_for_ct2():
                try:
                    _whisper_model = WhisperModel(model_path, device="cuda", compute_type="float16", local_files_only=True)
                    _whisper_backend = "faster"
                    _whisper_device = "cuda"
                    _whisper_model_name = target
                    return _whisper_backend, _whisper_device, _whisper_model
                except Exception:
                    pass

            cpu_threads = max(2, min(8, os.cpu_count() or 4))
            _whisper_model = WhisperModel(
                model_path,
                device="cpu",
                compute_type="int8",
                cpu_threads=cpu_threads,
                local_files_only=True,
            )
            _whisper_backend = "faster"
            _whisper_device = "cpu"
            _whisper_model_name = target
            return _whisper_backend, _whisper_device, _whisper_model

        import torch
        import whisper

        device = "cuda" if torch.cuda.is_available() else "cpu"
        _whisper_model = whisper.load_model(target, device=device)
        _whisper_backend = "openai"
        _whisper_device = device
        _whisper_model_name = target
        return _whisper_backend, _whisper_device, _whisper_model


def _warm_whisper(model_name):
    global _whisper_warmed
    backend, device, model = _load_whisper(model_name)
    if backend == "faster" and _whisper_warmed is not model:
        import numpy as np
        segments, _ = model.transcribe(
            np.zeros(16000, dtype=np.float32), language="tr", beam_size=1,
            without_timestamps=True, vad_filter=False,
        )
        tuple(segments)
        _whisper_warmed = model
    return backend, device


def _read_pcm16_wav_fast(audio_path):
    """Zero-ffmpeg direct loader for 16kHz mono 16-bit PCM WAV files."""
    if not isinstance(audio_path, io.BytesIO) and not str(audio_path).lower().endswith(".wav"):
        return None
    try:
        with wave.open(audio_path, "rb") as wf:
            if wf.getnchannels() == 1 and wf.getsampwidth() == 2 and wf.getframerate() == 16000:
                raw = wf.readframes(wf.getnframes())
                if not raw:
                    return None
                import numpy as np

                return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    except Exception:
        return None
    return None


def _clean_whisper_text(text, no_speech_probs=None):
    cleaned = str(text or "").strip()
    if not cleaned:
        return ""
    if _HALLUCINATION_RE.match(cleaned):
        return ""
    if no_speech_probs:
        if all(p >= 0.78 for p in no_speech_probs) and len(cleaned) < 40:
            return ""
    return cleaned


def _run_stt(audio_path, language="tr", model_name="base", fast=False, wav_base64=None):
    if wav_base64:
        audio_path = io.BytesIO(base64.b64decode(wav_base64, validate=True))
    elif not audio_path or not os.path.exists(audio_path):
        raise FileNotFoundError(f"Ses dosyasi bulunamadi: {audio_path}")
    backend, device, model = _load_whisper(model_name or "base")

    audio_input = _read_pcm16_wav_fast(audio_path)
    if audio_input is not None:
        import numpy as np

        if audio_input.size < 1600:
            return ""
        rms = float(np.sqrt(np.mean(np.square(audio_input))))
        if rms < 0.0035:
            return ""
    else:
        audio_input = audio_path

    # Always lock language="tr" to skip automatic language detection latency
    lang = language or "tr"

    if backend == "faster":
        with _whisper_thread_lock:
            segments, _info = model.transcribe(
                audio_input,
                language=lang,
                beam_size=1 if (fast or device == "cpu") else 2,
                best_of=1,
                temperature=0.0,
                condition_on_previous_text=False,
                vad_filter=False,
                without_timestamps=True,
            )
            seg_list = list(segments)
        text = " ".join(str(s.text or "").strip() for s in seg_list).strip()
        probs = [float(getattr(s, "no_speech_prob", 0.0)) for s in seg_list]
        return _clean_whisper_text(text, probs)

    import torch

    use_fp16 = torch.cuda.is_available()
    kwargs = {
        "language": lang,
        "fp16": use_fp16,
        "condition_on_previous_text": False,
        "temperature": 0.0,
        "no_speech_threshold": 0.65,
    }
    if fast:
        kwargs["beam_size"] = 1
        kwargs["best_of"] = 1
        kwargs["without_timestamps"] = True

    with _whisper_thread_lock:
        result = model.transcribe(audio_input, **kwargs)
    probs = [
        float(seg.get("no_speech_prob", 0.0))
        for seg in (result.get("segments") or [])
        if isinstance(seg, dict)
    ]
    return _clean_whisper_text(result.get("text"), probs)


async def _run_tts_memory(text, voice="tr-TR-EmelNeural", rate="+10%", pitch="+0Hz", out_path=None):
    """Zero-disk AsyncIO Edge-TTS stream directly to memory (optional file output if out_path set)."""
    import edge_tts

    clean = str(text or "").strip()
    if not clean:
        raise ValueError("Seslendirilecek metin bos.")
    comm = edge_tts.Communicate(
        clean,
        voice=voice or "tr-TR-EmelNeural",
        rate=rate or "+10%",
        pitch=pitch or "+0Hz",
    )
    buf = bytearray()
    async for chunk in comm.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            buf.extend(chunk["data"])
    if len(buf) < 100:
        raise RuntimeError("Edge-TTS bos ses verisi dondu.")
    if out_path:
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        with open(out_path, "wb") as f:
            f.write(buf)
    return base64.b64encode(bytes(buf)).decode("ascii")


_emit_lock = threading.Lock()


def _load_ema():
    global _ema_model
    with _ema_lock:
        if _ema_model is None:
            try:
                from ema_lightning import EMA
            except ModuleNotFoundError as exc:
                if exc.name != "ema_lightning":
                    raise
                raise RuntimeError("EMA Lightning kurulu değil. Bağlantı ve Ses bölümünden EMA Lightning’i Kur düğmesini kullan.") from exc
            device = "cpu"
            try:
                import torch
                if torch.cuda.is_available():
                    device = "cuda"
            except Exception:
                device = "cpu"
            try:
                _ema_model = EMA(device=device)
            except Exception:
                _ema_model = EMA(device="cpu")
        return _ema_model


def _stream_ema(req, cancelled):
    raw_speed = req.get("speed")
    if raw_speed is not None:
        try:
            speed = float(raw_speed)
        except Exception:
            speed = 1.0
    else:
        try:
            speed = 1.0 + int(str(req.get("rate") or "+0%").rstrip("%")) / 100.0
        except Exception:
            speed = 1.0
    speed = max(0.5, min(2.0, speed))
    kwargs = {"speed": speed, "sample_rate": 24000}
    raw_seed = req.get("seed")
    if raw_seed is not None:
        try:
            s_int = int(raw_seed)
            if s_int >= 0:
                kwargs["seed"] = s_int
        except Exception:
            pass
    chunks = _load_ema().stream(req["text"], **kwargs)
    try:
        for chunk in chunks:
            if cancelled.is_set():
                break
            pcm = (chunk.clip(-1, 1) * 32767).astype("<i2").tobytes()
            if pcm:
                _emit({"id": req["id"], "chunk": base64.b64encode(pcm).decode("ascii"), "sampleRate": 24000})
    finally:
        chunks.close()


def _warm_ema():
    global _ema_warmed
    with _ema_warm_lock:
        if not _ema_warmed:
            _load_ema().say("Merhaba.", sample_rate=24000)
            _ema_warmed = True


def _load_antalia():
    global _antalia_model
    with _antalia_lock:
        if _antalia_model is None:
            try:
                from antalia_mini import Antalia
            except ModuleNotFoundError as exc:
                if exc.name != "antalia_mini":
                    raise
                raise RuntimeError("Antalia-2 Mini kurulu değil. Bağlantı ve Ses bölümünden kurabilirsin.") from exc
            device = "cpu"
            try:
                import torch
                if torch.cuda.is_available():
                    device = "cuda"
            except Exception:
                device = "cpu"
            try:
                _antalia_model = Antalia(device=device, sample_rate=24000)
            except Exception:
                _antalia_model = Antalia(device="cpu", sample_rate=24000)
        return _antalia_model


def _stream_antalia(req, cancelled):
    raw_speed = req.get("speed")
    if raw_speed is not None:
        try:
            speed = float(raw_speed)
        except Exception:
            speed = 0.95
    else:
        try:
            speed = 0.95 * (1.0 + int(str(req.get("rate") or "+0%").rstrip("%")) / 100.0)
        except Exception:
            speed = 0.95
    speed = max(0.5, min(2.0, speed))
    kwargs = {"speed": speed}
    raw_seed = req.get("seed")
    if raw_seed is not None:
        try:
            s_int = int(raw_seed)
            if s_int >= 0:
                kwargs["seed"] = s_int
        except Exception:
            pass
    model = _load_antalia()
    sr = int(getattr(model, "sample_rate", 24000) or 24000)
    chunks = model.stream(req["text"], **kwargs)
    try:
        for chunk in chunks:
            if cancelled.is_set():
                break
            pcm = (chunk.clip(-1, 1) * 32767).astype("<i2").tobytes()
            if pcm:
                _emit({"id": req["id"], "chunk": base64.b64encode(pcm).decode("ascii"), "sampleRate": sr})
    finally:
        if hasattr(chunks, "close"):
            chunks.close()


def _warm_antalia():
    global _antalia_warmed
    with _antalia_warm_lock:
        if not _antalia_warmed:
            _load_antalia().say("Merhaba.", seed=0)
            _antalia_warmed = True


def _find_piper_model_path(model_name="tr_TR-dfki-medium"):
    appdata = os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Roaming")
    candidates = [
        os.path.join(appdata, "Katman", "araclar", "piper-voices", f"{model_name}.onnx"),
        os.path.join(appdata, "katman-ofis", "araclar", "piper-voices", f"{model_name}.onnx"),
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "piper-voices", f"{model_name}.onnx"),
    ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return ""


def _load_piper(model_name="tr_TR-dfki-medium"):
    with _piper_lock:
        if model_name in _piper_models:
            return _piper_models[model_name]
        model_path = _find_piper_model_path(model_name)
        if not model_path:
            raise FileNotFoundError(f"Yerel Türkçe erkek ses modeli bulunamadı: {model_name}.onnx")
        from piper.voice import PiperVoice
        voice = PiperVoice.load(model_path)
        _piper_models[model_name] = voice
        return voice


def _stream_piper(req, cancelled):
    model_name = req.get("model") or "tr_TR-dfki-medium"
    try:
        speed = float(req.get("speed") or 1.0)
    except Exception:
        speed = 1.0
    speed = max(0.5, min(2.0, speed))
    voice = _load_piper(model_name)
    sr = int(getattr(voice.config, "sample_rate", 22050) or 22050)
    try:
        from piper.config import SynthesisConfig
        syn_cfg = SynthesisConfig(length_scale=round(1.0 / speed, 3))
        chunks = voice.synthesize(req["text"], syn_config=syn_cfg)
    except Exception:
        chunks = voice.synthesize(req["text"])
    for chunk in chunks:
        if cancelled.is_set():
            break
        raw = getattr(chunk, "audio_int16_bytes", None)
        if raw:
            chunk_sr = int(getattr(chunk, "sample_rate", sr) or sr)
            _emit({"id": req["id"], "chunk": base64.b64encode(raw).decode("ascii"), "sampleRate": chunk_sr})


def _emit(obj):
    with _emit_lock:
        sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
        sys.stdout.flush()


async def _handle(req):
    global _whisper_async_lock
    if _whisper_async_lock is None:
        _whisper_async_lock = asyncio.Lock()

    req_id = req.get("id")
    cmd = req.get("cmd")
    try:
        if cmd == "ping":
            has_faster = _has_faster_whisper()
            has_openai = _has_openai_whisper()
            has_edge = importlib.util.find_spec("edge_tts") is not None
            has_cuda = has_faster and _has_cuda_for_ct2()
            _emit({
                "id": req_id,
                "ok": True,
                "whisper": bool(has_faster or has_openai),
                "fasterWhisper": bool(has_faster),
                "cuda": bool(has_cuda),
                "edgeTts": bool(has_edge),
                "ema": importlib.util.find_spec("ema_lightning") is not None,
                "antalia": importlib.util.find_spec("antalia_mini") is not None,
                "openWakeWord": _has_openwakeword(),
                "sounddevice": _has_sounddevice(),
                "docx": _has_docx(),
            })
        elif cmd == "list_mics":
            mics = await asyncio.to_thread(_list_input_mics)
            _emit({"id": req_id, "ok": True, "mics": mics})
        elif cmd == "wake_start":
            info = await asyncio.to_thread(_start_wake_listener, req)
            _emit({"id": req_id, "ok": True, **info})
        elif cmd == "wake_stop":
            await asyncio.to_thread(_stop_wake_listener)
            _emit({"id": req_id, "ok": True, "listening": False})
        elif cmd == "make_docx":
            saved = await asyncio.to_thread(_make_docx_file, req.get("out"), req.get("title") or "", req.get("paragraphs") or [])
            _emit({"id": req_id, "ok": True, "path": saved})
        elif cmd == "warmup":
            model_name = req.get("model") or "base"
            async with _whisper_async_lock:
                backend, device = await asyncio.to_thread(_warm_whisper, model_name)
            _emit({"id": req_id, "ok": True, "model": model_name, "backend": backend, "device": device})
        elif cmd == "warmup_ema":
            await asyncio.to_thread(_warm_ema)
            _emit({"id": req_id, "ok": True})
        elif cmd in ("stt", "stt_fast"):
            fast_mode = cmd == "stt_fast" or bool(req.get("fast"))
            async with _whisper_async_lock:
                text = await asyncio.to_thread(
                    _run_stt,
                    req.get("audio"),
                    req.get("language") or "tr",
                    req.get("model") or "base",
                    fast_mode,
                    req.get("wavBase64"),
                )
            _emit({"id": req_id, "ok": True, "text": text, "backend": _whisper_backend, "device": _whisper_device})
        elif cmd == "ema":
            cancelled = threading.Event()
            _synthesis[req_id] = cancelled
            try:
                await asyncio.to_thread(_stream_ema, req, cancelled)
                _emit({"id": req_id, "ok": True})
            finally:
                _synthesis.pop(req_id, None)
        elif cmd == "antalia":
            cancelled = threading.Event()
            _synthesis[req_id] = cancelled
            try:
                await asyncio.to_thread(_stream_antalia, req, cancelled)
                _emit({"id": req_id, "ok": True})
            finally:
                _synthesis.pop(req_id, None)
        elif cmd == "warmup_antalia":
            await asyncio.to_thread(_warm_antalia)
            _emit({"id": req_id, "ok": True})
        elif cmd == "piper":
            cancelled = threading.Event()
            _synthesis[req_id] = cancelled
            try:
                await asyncio.to_thread(_stream_piper, req, cancelled)
                _emit({"id": req_id, "ok": True})
            finally:
                _synthesis.pop(req_id, None)
        elif cmd == "cancel":
            event = _synthesis.get(req.get("target"))
            if event:
                event.set()
        elif cmd == "tts":
            b64 = await _run_tts_memory(
                req.get("text"),
                req.get("voice") or "tr-TR-EmelNeural",
                req.get("rate") or "+10%",
                req.get("pitch") or "+0Hz",
                req.get("out") or None,
            )
            _emit({"id": req_id, "ok": True, "base64": b64, "out": req.get("out") or ""})
        else:
            _emit({"id": req_id, "ok": False, "error": f"Bilinmeyen komut: {cmd}"})
    except Exception as exc:
        _emit({"id": req_id, "ok": False, "error": str(exc), "trace": traceback.format_exc()[-400:]})


async def _main():
    global _whisper_async_lock
    _whisper_async_lock = asyncio.Lock()

    if len(sys.argv) >= 2 and sys.argv[1] == "--check":
        await _handle({"id": "check", "cmd": "ping"})
        return

    _emit({"ready": True})
    loop = asyncio.get_running_loop()
    tasks = set()
    # Some ML imports inspect sys.stdin. A pending IPC read must not lock that object.
    with os.fdopen(os.dup(sys.stdin.fileno()), "rb") as incoming:
        while True:
            line = await loop.run_in_executor(None, incoming.readline)
            if not line:
                break
            line = line.strip()
            if not line:
                continue
            try:
                req = json.loads(line)
            except Exception as exc:
                _emit({"id": None, "ok": False, "error": f"JSON hatasi: {exc}"})
                continue
            t = asyncio.create_task(_handle(req))
            tasks.add(t)
            t.add_done_callback(tasks.discard)

    _stop_wake_listener()
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if sys.platform == "win32" and "--check" not in sys.argv and importlib.util.find_spec("numpy") is not None:
        # Load the native NumPy runtime before starting the IPC and inference threads.
        import numpy
    asyncio.run(_main())
