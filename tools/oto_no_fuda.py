# -*- coding: utf-8 -*-
"""音の札（oto_no_fuda）：音の素材を、聞こえない AI が読める字と数にする（2026-12-05）。

  python tools\\oto_no_fuda.py <音か動画のファイル>... [--json 出す紙] [--yoko] [--mimi モジュール:関数] [--koe-nashi] [--terasu]

  --json 紙     … 札（JSON・UTF-8・BOM なし）をその紙に書く（ファイルが一つの時だけ）。無ければ画面に出す。
  --yoko        … 台帳の横（background_assets\\_metadata\\oto_no_fuda\\<ファイル名>.fuda.json）に置く。
                  今の台帳（_metadata\\assets\\*.meta.json・assets.index.json）には書かない。
  --mimi M:F    … 声の試し聞きに使う音声認識を差し込む（Python のモジュール:関数）。環境変数 OTO_NO_FUDA_MIMI でも同じ。
                  関数は「int16・16kHz・モノラルの numpy 配列」を受けて、聞き取った字（str）を返す物。
                  この道具に音声認識は入っていない。差し込まなければ、voice は「聞いていない」になる。
  --koe-nashi   … 声の試し聞きを飛ばす（差し込んだ音声認識を起こさない）。数だけ欲しい時に。
  --terasu      … 札の数を、ffmpeg の別の測り方（loudnorm・volumedetect・silencedetect）と照らして cross_check に書く。
  --muon / --muon-byou … 無音の線（既定 -60 dBFS・全部の道の標本がこの線より下なら無音）・無音の区間に載せる長さ（既定 0.3 秒）。

札の欄（一つの音につき JSON 一つ）：
  format        … コーデック・サンプルレート・道の数（ステレオか）・ビットレート
  duration_sec  … 長さ（実際にほどいた標本の数 ÷ サンプルレート。入れ物に書いてある長さは container_duration_sec）
  loudness      … 統合ラウドネス（LUFS）・真のピーク（dBTP）・大きさの幅（LRA）＝ffmpeg の ebur128。
                  短い効果音（0.4 秒の窓が入らない）は LUFS が出ないので、全体の RMS と標本のピーク（numpy）も必ず書く。
  silence       … 頭と終わりの無音・無音の区間
  loop_seam     … 終わりと頭をつないだ時の音の跳び（終わり 50ms と頭 50ms の大きさの差・波形の跳び・波形とスペクトルの相関）。
                  そのまま継いだ時（as_is）と、頭と終わりの無音を削って継いだ時（trimmed・削る無音が 20ms 以上ある時だけ）。
  stereo        … 道が二つか・中身も左右で違うか（左右が同じなら「中身はモノラル」）
  voice         … 声が入っているか（短い試し聞き。音声認識は外から差し込む口。差し込まなければ「聞いていない」）
  tempo         … テンポ（自前の粗い見積もり・確からしさ付き。はっきりしなければ null）
  mood_words    … 雰囲気の言葉（今回は作らない＝空の欄）
  yomi          … 上の数を、人や AI がそのまま読める短い文にした物

使う物：ffmpeg（imageio_ffmpeg の ffmpeg か PATH の ffmpeg）と numpy だけ。音声認識は入っていない（差し込めば使う）。

できない事：
- 雰囲気（明るい・怖い）は分からない。調（キー）も出さない。
- 声は「差し込んだ音声認識が字にできるか」しか見ない。歌・認識が対応しない言葉・叫び・泣き声は字にならない。
  曲や効果音に、認識が短いでたらめな字を当てる事がある。
- ループの見立ては、継ぎ目の 50ms しか見ていない。曲として繰り返して自然か（拍・小節・フレーズが合うか）は分からない。
- テンポは、10ms ごとの大きさの立ち上がりの自己相関だけ。倍・半分の読み違いがありうる。合成の音でしか確かめていない。
- 見立て（verdict）の線は、仮の線（下の定数）。数そのものを先に見てほしい。
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

import numpy as np

FUDA_VERSION = 1
HOP_SEC = 0.01          # 大きさを数える刻み（秒）
SILENCE_DB = -60.0      # これより下は無音（全部の道の標本の振れ幅で見る＝silencedetect と同じ見方）
SILENCE_MIN_SEC = 0.3   # これ以上続いたら無音の区間に載せる
SEAM_MS = 50            # 継ぎ目で見る幅（終わり 50ms と頭 50ms）
KEEP_SEC = 5.0          # 頭と終わりの波形を手元に残す長さ（これより長い無音は、削った時の継ぎ目を出せない）
FLOOR_DB = -120.0       # 大きさの床
EAR_RATE = 16000

# 見立ての線（仮の線。数ではなく、数を読む時の目安）
GAP_SEC = 0.02          # 継ぎ目に入る無音がこれ以上なら「隙間が入る」
LEVEL_JUMP_DB = 6.0     # 継ぎ目の前後の大きさの差が、これ以上で、かつこの音の普段の動き（natural_level_step_db）も越えたら「大きさが跳ぶ」
CLICK_RATIO = 3.0       # 継ぎ目の一歩が、近くの一番大きい一歩のこの倍以上で
CLICK_ABS = 0.02        # かつ跳びそのものがこれ以上（1.0 が一杯）なら「プチッと鳴る見込み」
FADE_DB = 20.0          # 終わりが全体よりこれ以上小さいなら「消えていく終わり」
SOFT_SPEC_CORR = 0.85   # 大きさが跳んでも、継ぎ目の前後の音の中身（spectrum_corr）がこれ以上で波も跳ばないなら ng にせず注に（2026-12-05・人の耳での照らし 1 件から）
VOICE_MIN_CHARS = 5     # 聞き取った字が、一つの窓でこれ以上なら「声が入っている見込み」
LRA_MIN_SEC = 10.0      # これより短い音は LRA を出さない（3 秒の窓の数なので、短い音では当てにならない）
TEMPO_MIN_SEC = 8.0     # これより短い音はテンポを測らない
TEMPO_MIN_CONF = 0.2    # 自己相関の山がこれより低ければ「拍がはっきりしない」

HERE = os.path.dirname(os.path.abspath(__file__))
BGF = os.path.dirname(HERE)                                   # BackgroundForge の根
# 素材の置き場は、道具の本体（src/paths.js）と同じく、環境変数 BACKGROUNDFORGE_ASSETS_DIR で変えられる。
ASSETS = os.environ.get("BACKGROUNDFORGE_ASSETS_DIR") or os.path.join(BGF, "background_assets")
YOKO = os.path.join(ASSETS, "_metadata", "oto_no_fuda")

_CHANNELS = {"mono": 1, "stereo": 2, "2.1": 3, "3.0": 3, "quad": 4, "4.0": 4, "5.0": 5, "5.1": 6, "6.1": 7, "7.1": 8}


def ffmpeg_path():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        p = shutil.which("ffmpeg")
        if not p:
            raise RuntimeError("ffmpeg が見つからない（imageio_ffmpeg も PATH の ffmpeg も無い）")
        return p


def _run(args):
    r = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return r.returncode, r.stdout, r.stderr.decode("utf-8", "replace")


def db(p):
    """音の力（二乗の平均）→ dB。床は -120。"""
    return float(max(10.0 * np.log10(max(float(p), 1e-30)), FLOOR_DB))


def db_amp(a):
    """振れ幅（1.0 が一杯）→ dBFS。床は -120。"""
    return float(max(20.0 * np.log10(max(float(a), 1e-30)), FLOOR_DB))


def _r(v, n=2):
    return None if v is None else round(float(v), n)


def probe(path):
    """ffmpeg -i の字から、最初の音の道の形を読む（ffprobe は使わない＝imageio_ffmpeg に入っていない）。"""
    if not os.path.isfile(path):
        raise FileNotFoundError("ファイルが無い: " + str(path))
    _, _, err = _run([ffmpeg_path(), "-hide_banner", "-nostdin", "-i", str(path)])
    m = re.search(r"Stream #[^\n]*?: Audio: ([^\n]+)", err)
    if not m:
        raise RuntimeError("音の道が無い（か、ffmpeg が読めない）: " + err.strip()[-300:])
    line = m.group(1)
    rate = re.search(r"(\d+) Hz", line)
    if not rate:
        raise RuntimeError("サンプルレートが読めない: " + line)
    parts = [s.strip() for s in line.split(",")]
    layout = parts[2] if len(parts) > 2 else ""
    key = layout.split("(")[0]
    nch = re.match(r"(\d+) channels", layout)
    channels = int(nch.group(1)) if nch else _CHANNELS.get(key)
    br = re.search(r"(\d+) kb/s", line)
    dur = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", err)
    return {
        "codec": parts[0].split(" ")[0],
        "sample_rate": int(rate.group(1)),
        "channels": channels,                 # None＝並びの名前が読めなかった（その時は二つに畳んで測る）
        "channel_layout": layout,
        "bitrate_kbps": int(br.group(1)) if br else None,
        "container_duration_sec": (int(dur.group(1)) * 3600 + int(dur.group(2)) * 60 + float(dur.group(3))) if dur else None,
        "has_video": bool(re.search(r"Stream #[^\n]*?: Video:", err)),
    }


def _ebur128_summary(err):
    """ebur128 の Summary の字 → (I, LRA, 真のピーク)。読めない物は None。"""
    s = err[err.rfind("Summary:"):] if "Summary:" in err else ""
    f = lambda pat: (lambda m: float(m.group(1)) if m else None)(re.search(pat, s))
    return f(r"I:\s+(-?[\d.]+|-?inf|nan) LUFS"), f(r"LRA:\s+(-?[\d.]+) LU"), f(r"Peak:\s+(-?[\d.]+|-?inf) dBFS")


def decode_and_measure(path, info, thr_db=SILENCE_DB, min_sec=SILENCE_MIN_SEC):
    """一度だけほどいて、ebur128 の数と、10ms ごとの大きさ・無音の続き（標本一つの細かさ）・頭と終わりの波形・左右の和を取る
    （長い音でも手元に全部は持たない）。無音＝全部の道の標本が線より下（silencedetect と同じ見方）。"""
    rate = info["sample_rate"]
    ch = info["channels"] or 2
    hop = max(1, rate // 100)
    keep = int(rate * KEEP_SEC)
    bpf = 4 * ch
    args = [ffmpeg_path(), "-hide_banner", "-nostdin", "-nostats", "-i", str(path), "-vn", "-map", "0:a:0",
            "-af", "ebur128=peak=true:framelog=quiet", "-ar", str(rate), "-ac", str(ch),
            "-f", "f32le", "-acodec", "pcm_f32le", "pipe:1"]
    powers, runs = [], []
    head_m, tail_m = np.zeros(0, np.float32), np.zeros(0, np.float32)
    n_total, sample_peak, s_l2, s_r2, s_lr = 0, 0.0, 0.0, 0.0, 0.0
    thr, need = 10.0 ** (thr_db / 20.0), max(1, int(round(min_sec * rate)))
    first_sound, last_sound = None, None                    # 音のある最初と最後の標本
    with tempfile.TemporaryFile() as errf:          # stderr は紙に流す（管が詰まって固まらないように）
        p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=errf)
        try:
            while True:
                buf = p.stdout.read(hop * 500 * bpf)
                if not buf:
                    break
                x = np.frombuffer(buf[:len(buf) // bpf * bpf], dtype="<f4").reshape(-1, ch)
                n = len(x)
                if n == 0:
                    break
                mono = x.mean(axis=1)
                amax = np.abs(x).max(axis=1)
                pw = (x.astype(np.float64) ** 2).mean(axis=1)
                idx = np.arange(0, n, hop)
                nz = np.flatnonzero(amax >= thr)
                if len(nz):
                    if first_sound is None:
                        first_sound = n_total + int(nz[0])
                    mae = 0 if last_sound is None else last_sound + 1      # 前の塊から続いている無音の頭
                    if n_total + int(nz[0]) - mae >= need:
                        runs.append((mae, n_total + int(nz[0])))
                    for g in np.flatnonzero(np.diff(nz) - 1 >= need):
                        runs.append((n_total + int(nz[g]) + 1, n_total + int(nz[g + 1])))
                    last_sound = n_total + int(nz[-1])
                powers.append(np.add.reduceat(pw, idx) / np.diff(np.append(idx, n)))
                sample_peak = max(sample_peak, float(amax.max()))
                if ch >= 2:
                    l, r = x[:, 0].astype(np.float64), x[:, 1].astype(np.float64)
                    s_l2 += float(l @ l); s_r2 += float(r @ r); s_lr += float(l @ r)
                if len(head_m) < keep:
                    head_m = np.concatenate([head_m, mono])[:keep]
                tail_m = np.concatenate([tail_m, mono])[-keep:]
                n_total += n
        finally:
            p.stdout.close()
            rc = p.wait()
        errf.seek(0)
        err = errf.read().decode("utf-8", "replace")
    if rc != 0 and n_total == 0:
        raise RuntimeError("ffmpeg が音をほどけなかった: " + err.strip()[-300:])
    i, lra, tp = _ebur128_summary(err)
    mae = 0 if last_sound is None else last_sound + 1
    if n_total - mae >= need or (last_sound is None and n_total):
        runs.append((mae, n_total))
    return {
        "rate": rate, "ch": ch, "hop": hop, "n": n_total,
        "power": np.concatenate(powers) if powers else np.zeros(0),
        "head_m": head_m, "tail_m": tail_m, "first_sound": first_sound, "last_sound": last_sound, "runs": runs,
        "sample_peak": sample_peak, "s_l2": s_l2, "s_r2": s_r2, "s_lr": s_lr,
        "ebur_i": i, "ebur_lra": lra, "ebur_tp": tp,
    }


def silence_block(m, thr_db=SILENCE_DB, min_sec=SILENCE_MIN_SEC):
    """頭と終わりの無音・無音の区間。返す物＝(札の欄, 音の始まりの標本, 音の終わりの標本（含まない）)。"""
    rate, n = m["rate"], m["n"]
    iv = [[_r(a / rate, 3), _r(b / rate, 3)] for a, b in m["runs"]]
    out = {"threshold_dbfs": thr_db, "min_sec": min_sec, "all_silent": m["first_sound"] is None}
    if out["all_silent"]:
        out.update(head_sec=_r(n / rate, 3), tail_sec=_r(n / rate, 3), intervals=iv, total_sec=_r(n / rate, 3))
        return out, n, n
    start, end = m["first_sound"], m["last_sound"] + 1
    out.update(head_sec=_r(start / rate, 3), tail_sec=_r((n - end) / rate, 3), intervals=iv,
               total_sec=_r(sum(b - a for a, b in m["runs"]) / rate, 3))
    return out, start, end


def _best_corr(tail, head):
    """頭の波形の真ん中の半分を、終わりの波形の上でずらして、一番よく重なる所の相関（-1〜1）。位相のずれは問わない。"""
    n = min(len(tail), len(head))
    if n < 16:
        return None
    h = head[n // 4:n // 4 + n // 2].astype(np.float64)
    t = tail[-n:].astype(np.float64)
    h = h - h.mean()
    eh = float(h @ h)
    if eh <= 1e-20:
        return None
    w = len(h)
    c = np.correlate(t, h, "valid")
    cs = np.concatenate([[0.0], np.cumsum(t)])
    cs2 = np.concatenate([[0.0], np.cumsum(t * t)])
    et = (cs2[w:] - cs2[:-w]) - (cs[w:] - cs[:-w]) ** 2 / w     # 窓ごとの、平均を引いた力
    ok = et > 1e-20
    if not ok.any():
        return None
    return float(np.max(c[ok] / np.sqrt(et[ok] * eh)))


def _spec_corr(tail, head):
    """終わりと頭のスペクトル（音色）の相関（-1〜1）。雨のような雑音でも、同じ音色なら高く出る。"""
    n = min(len(tail), len(head))
    if n < 64:
        return None
    w = np.hanning(n)
    a = np.log10(np.abs(np.fft.rfft(tail[-n:] * w)) + 1e-9)
    b = np.log10(np.abs(np.fft.rfft(head[:n] * w)) + 1e-9)
    if a.std() < 1e-9 or b.std() < 1e-9:
        return None
    return float(np.corrcoef(a, b)[0, 1])


def seam(tail, head):
    """終わりの波形と頭の波形（道を一つに混ぜた物）→ つないだ時の跳びの数。"""
    tail, head = np.asarray(tail, np.float64), np.asarray(head, np.float64)
    if len(tail) < 2 or len(head) < 2:
        return None
    lt, lh = db(np.mean(tail ** 2)), db(np.mean(head ** 2))
    jump = abs(float(head[0] - tail[-1]))
    step = max(float(np.abs(np.diff(tail)).max()), float(np.abs(np.diff(head)).max()))
    return {
        "tail_dbfs": _r(lt, 1), "head_dbfs": _r(lh, 1), "level_diff_db": _r(lh - lt, 1),
        "jump": _r(jump, 4),                                   # つないだ所の一歩（1.0 が一杯）
        "jump_ratio": _r(jump / step, 2) if step > 1e-9 else (0.0 if jump <= 1e-9 else None),  # 近くの一番大きい一歩の何倍か
        "waveform_corr": _r(_best_corr(tail, head), 3),
        "spectrum_corr": _r(_spec_corr(tail, head), 3),
    }


def natural_step_db(m, start, end, win_ms=SEAM_MS):
    """この音の中で、隣り合う 50ms の大きさが普段どのくらい動くか（差の大きさの 95% 点・dB）。拍のある曲は、継ぎ目でなくても数 dB 動く。"""
    k = max(1, int(round(win_ms / 1000.0 / HOP_SEC)))
    p = m["power"][start // m["hop"]:max(start // m["hop"], -(-end // m["hop"]))]
    nw = len(p) // k
    if nw < 8:
        return None
    d = 10.0 * np.log10(np.maximum(p[:nw * k].reshape(nw, k).mean(axis=1), 1e-12))
    return float(np.percentile(np.abs(np.diff(d)), 95))


def loop_block(m, start, end, sil, overall_rms_db):
    """ループの継ぎ目。そのまま継いだ時（as_is）と、頭と終わりの無音を削って継いだ時（trimmed）。"""
    rate, n = m["rate"], m["n"]
    nat = natural_step_db(m, start, end)
    out = {"window_ms": SEAM_MS, "as_is": None, "trimmed": None, "natural_level_step_db": _r(nat, 1),
           "verdict_code": None, "verdict": None, "reasons": [],
           "note": "見立ては継ぎ目の %dms だけを見た見込み。相関が低い＝継げない、ではない（音の高さが変わるだけでも下がる）。線は道具の頭の定数（仮の線）。" % SEAM_MS}
    if sil["all_silent"] or n < 4:
        out.update(verdict_code="ng", verdict="全部が無音（か、短すぎる）", reasons=["音が無い"])
        return out
    w = max(2, min(int(rate * SEAM_MS / 1000), n // 2))
    out["as_is"] = seam(m["tail_m"][-w:], m["head_m"][:w])
    wt = max(2, min(int(rate * SEAM_MS / 1000), (end - start) // 2))
    if wt != int(rate * SEAM_MS / 1000):
        out["window_ms"] = _r(1000.0 * wt / rate, 1)
    te = len(m["tail_m"]) - (n - end)                         # 手元の終わりの波形の中での、音の終わり
    gap = (start + (n - end)) / rate
    if gap < GAP_SEC:
        pass                                                  # 削る無音が無い＝trimmed は null（as_is と同じ）
    elif start + wt <= len(m["head_m"]) and te - wt >= 0:
        out["trimmed"] = seam(m["tail_m"][te - wt:te], m["head_m"][start:start + wt])
    else:
        out["note"] += " 頭か終わりの無音が %.0f 秒より長いので、削った時の継ぎ目は出していない。" % KEEP_SEC
    reasons, bad = [], False
    if gap >= GAP_SEC:
        reasons.append("そのまま継ぐと、継ぎ目に無音が %.0fms 入る（頭 %.0fms＋終わり %.0fms）" % (gap * 1000, start * 1000.0 / rate, (n - end) * 1000.0 / rate))
    s = out["trimmed"] or out["as_is"]
    if s:
        if overall_rms_db - s["tail_dbfs"] >= FADE_DB:
            bad = True
            reasons.append("終わりが消えていく（終わりの %dms が全体より %.0fdB 小さい）＝一発の音か、フェードアウトで終わる音" % (out["window_ms"], overall_rms_db - s["tail_dbfs"]))
        if abs(s["level_diff_db"]) >= max(LEVEL_JUMP_DB, nat or 0.0):
            # 2026-12-05・人の耳での照らし 1 件：緊迫した曲のループが +7dB・spectrum_corr 0.888・波の跳びなしで、
            # 聞いた人には「そこまで不自然ではない」と聞こえた。音の中身が似ていて波が跳ばないなら、大きさの段だけでは ng にしない（仮・一件）。
            click = s["jump_ratio"] is not None and s["jump_ratio"] >= CLICK_RATIO and s["jump"] >= CLICK_ABS
            similar = s.get("spectrum_corr") is not None and s["spectrum_corr"] >= SOFT_SPEC_CORR
            if similar and not click:
                out["level_step_note"] = "継ぎ目で大きさが %+.0fdB 変わる。音の中身は似ていて波は跳ばない＝拍の頭で始まる曲の自然な段かもしれない（人の耳の照らし 1 件で ng から注に下げた）" % s["level_diff_db"]
            else:
                bad = True
                reasons.append("継ぎ目で大きさが %+.0fdB 跳ぶ（この音の普段の動きは %s）" % (s["level_diff_db"], "±%.0fdB まで" % nat if nat is not None else "短くて分からない"))
        if s["jump_ratio"] is not None and s["jump_ratio"] >= CLICK_RATIO and s["jump"] >= CLICK_ABS:
            bad = True
            reasons.append("継ぎ目で波形が跳ぶ（近くの一番大きい一歩の %.0f 倍）＝プチッと鳴る見込み" % s["jump_ratio"])
    out["reasons"] = reasons
    if bad:
        out.update(verdict_code="ng", verdict="継ぎ目が目立つ見込み（ループ向きではない）")
    elif gap >= GAP_SEC:
        out.update(verdict_code="trim", verdict="頭と終わりの無音を削れば、継げる見込み")
    else:
        out.update(verdict_code="ok", verdict="そのまま継げる見込み")
    return out


def stereo_block(m, info):
    ch = info["channels"]
    out = {"channels": ch, "channel_layout": info["channel_layout"], "is_stereo": bool(ch and ch >= 2),
           "lr_correlation": None, "side_to_mid_db": None, "verdict": None}
    if ch is None:
        out["verdict"] = "道の並びの名前が読めなかった（二つに畳んで測った）"
    elif ch == 1:
        out["verdict"] = "モノラル（道が一つ）"
    else:
        l2, r2, lr = m["s_l2"], m["s_r2"], m["s_lr"]
        mid, side = l2 + r2 + 2 * lr, l2 + r2 - 2 * lr       # (L+R)² と (L-R)² の和
        if l2 > 0 and r2 > 0:
            out["lr_correlation"] = _r(lr / np.sqrt(l2 * r2), 3)
        if mid > 0:
            out["side_to_mid_db"] = _r(db(max(side, 0.0) / mid), 1)
        if mid <= 0 and side <= 0:
            out["verdict"] = "道は二つ以上だが、音が無い"
        elif out["side_to_mid_db"] is not None and out["side_to_mid_db"] <= -50.0:
            out["verdict"] = "道は二つだが、中身はモノラル（左右が同じ）"
        else:
            out["verdict"] = "ステレオ（左右で中身が違う）" if ch == 2 else "道が %d 本（左右の数は、最初の二本だけを見た）" % ch
    return out


def tempo_block(m):
    """テンポの粗い見積もり：10ms ごとの大きさ（dB）の立ち上がりを並べ、自己相関の山（50〜200 BPM）を探す。"""
    out = {"bpm": None, "confidence": None, "source": "自前の見積もり（10ms ごとの大きさの立ち上がりの自己相関・numpy）",
           "note": None}
    hop_sec = m["hop"] / m["rate"]
    p = m["power"]
    if len(p) * hop_sec < TEMPO_MIN_SEC:
        out["note"] = "短い（%.0f 秒未満）ので測っていない" % TEMPO_MIN_SEC
        return out
    e = 10.0 * np.log10(np.maximum(p, 1e-12))
    e = np.maximum(e, e.max() - 60.0)
    on = np.maximum(np.diff(e), 0.0)
    on = on - on.mean()
    if float(np.percentile(e, 95) - np.percentile(e, 5)) < 3.0:
        out["note"] = "大きさがほとんど動かない（拍が無い）"
        return out
    f = np.fft.rfft(on, 2 * len(on))
    ac = np.fft.irfft(f * np.conj(f))[:len(on)]
    ac = ac / ac[0]
    lo, hi = int(round(0.3 / hop_sec)), min(int(round(1.2 / hop_sec)), len(ac) - 2)
    if hi <= lo:
        return out
    k = lo + int(np.argmax(ac[lo:hi + 1]))
    conf = float(ac[k])
    if k in (lo, hi):                                         # 山が範囲の端＝範囲の中に山が無い
        out["note"] = "拍がはっきりしない（50〜200 BPM の中に自己相関の山が無い）"
        return out
    if conf < TEMPO_MIN_CONF:
        out["confidence"] = _r(conf, 2)
        out["note"] = "拍がはっきりしない（自己相関の山が %.2f）" % conf
        return out
    d = ac[k - 1] - 2 * ac[k] + ac[k + 1]
    lag = k + (0.5 * (ac[k - 1] - ac[k + 1]) / d if abs(d) > 1e-12 else 0.0)
    bpm = 60.0 / (lag * hop_sec)
    out.update(bpm=_r(bpm, 1), confidence=_r(conf, 2),
               note="確からしさ＝自己相関の山の高さ（0〜1）。10ms 刻みなので ±3 BPM ほどの粗さ。倍（%.0f）か半分（%.0f）の読み違いがありうる。合成の音でしか確かめていない。" % (bpm * 2, bpm / 2))
    return out


def _decode_16k(path, a, b):
    args = [ffmpeg_path(), "-hide_banner", "-loglevel", "error", "-nostdin", "-ss", "%.3f" % a, "-t", "%.3f" % (b - a),
            "-i", str(path), "-vn", "-ac", "1", "-ar", str(EAR_RATE), "-f", "s16le", "-acodec", "pcm_s16le", "pipe:1"]
    rc, out, _ = _run(args)
    return np.frombuffer(out[:len(out) // 2 * 2], dtype=np.int16)


# ── 声の有無：音声認識を差し込む口 ──────────────────────────────
# この道具は音声認識を持たない。声が入っているかを見たい時は、自分の音声認識を外から差し込む。
#   差し込む物＝Python の関数： (int16・16kHz・モノラルの numpy 配列) → 聞き取った字（str。聞き取れなければ ""）
#   差し込み方＝--mimi モジュール:関数 ／ 環境変数 OTO_NO_FUDA_MIMI=モジュール:関数 ／ make_card(path, ear=関数)
# 差し込まれていなければ、voice の欄は「聞いていない」になる（声が無い、とは書かない）。
_ear = None
_ear_spec = None


def load_ear(spec):
    """"モジュール:関数" を読んで、差し込む関数を返す（関数の名前を省いたら transcribe）。読めなければ、訳の字（str）を返す。"""
    import importlib
    try:
        mod, _, fn = str(spec).partition(":")
        f = getattr(importlib.import_module(mod), fn or "transcribe")
        if not callable(f):
            raise TypeError("呼べる物ではない")
        return f
    except Exception as e:
        return "音声認識を読めない（%s）: %s" % (spec, str(e)[:120] or type(e).__name__)


def default_ear():
    """差し込まれた音声認識（--mimi か環境変数 OTO_NO_FUDA_MIMI）を返す。差し込まれていなければ None。"""
    global _ear
    if _ear is None:
        spec = _ear_spec or os.environ.get("OTO_NO_FUDA_MIMI", "")
        _ear = load_ear(spec) if spec else "音声認識を差し込んでいない"
    return _ear if callable(_ear) else None


def voice_block(path, start_sec, end_sec, ear):
    """短い試し聞き：音のある所から、8 秒までの窓を三つまで、差し込まれた音声認識（ear）に渡して、字が出るかを見る。"""
    out = {"guess": None, "has_text": None, "text": "", "listened": [], "verdict": None,
           "source": "外から差し込んだ音声認識（--mimi／OTO_NO_FUDA_MIMI／make_card の ear）。この道具には入っていない",
           "note": "差し込んだ音声認識が字にできるかだけを見た。歌・認識が対応しない言葉・叫び・泣き声は字にならない。曲や効果音に、認識が短いでたらめな字を当てる事がある（「はい」「あれ」など）。字が出ない＝声が無い、とは言い切れない。"}
    span = end_sec - start_sec
    if span <= 0:
        out.update(guess="none", has_text=False, verdict="音が無い")
        return out
    if ear is None:
        out["guess"] = "not_listened"
        out["verdict"] = "聞いていない（声の試し聞きを使わなかった）" if not isinstance(_ear, str) else "聞いていない（%s）" % _ear
        return out
    if span <= 12.0:
        wins = [(start_sec, end_sec)]
    else:
        wins = [(start_sec + span * f, start_sec + span * f + 8.0) for f in (0.0, 0.4, 0.75)]
    texts = []
    for a, b in wins:
        x = _decode_16k(path, a, b)
        t = ear(x) if len(x) > EAR_RATE // 20 else ""
        out["listened"].append({"from_sec": _r(a, 2), "to_sec": _r(b, 2), "text": t})
        if t:
            texts.append(t)
    out["text"] = " ／ ".join(texts)
    # 窓ごとに数える（三つの窓に「はい」が一つずつ、を足して声にしない＝12/5 の実測：雨の音で起きた）
    chars = max([len(re.sub(r"[\s、。！？!?,.・ー～…「」]", "", t)) for t in texts] or [0])
    out["has_text"] = chars > 0
    if chars >= VOICE_MIN_CHARS:
        out.update(guess="voice", verdict="声が入っている見込み（音声認識で、一つの窓に %d 字が出た）" % chars)
    elif chars > 0:
        out.update(guess="unclear", verdict="短い字だけが出た（一つの窓に %d 字まで）＝認識が音に当てたでたらめの見込み。声とは言えない" % chars)
    else:
        out.update(guess="none", verdict="字は出なかった＝差し込んだ音声認識が聞き取れる話し声は無い見込み")
    return out


def cross_check(path, card, thr_db=SILENCE_DB, min_sec=SILENCE_MIN_SEC):
    """札の数を、ffmpeg の別の測り方と照らす（loudnorm＝別の実装の BS.1770・volumedetect・silencedetect）。"""
    ff = ffmpeg_path()
    out = {}
    _, _, err = _run([ff, "-hide_banner", "-nostdin", "-nostats", "-i", str(path), "-vn", "-map", "0:a:0",
                      "-af", "loudnorm=print_format=json", "-f", "null", "-"])
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", err)
    if m:
        j = json.loads(m.group(0))
        num = lambda s: (lambda v: v if np.isfinite(v) else None)(float(s))
        ln = {"integrated_lufs": num(j["input_i"]), "true_peak_dbtp": num(j["input_tp"]), "lra_lu": num(j["input_lra"])}
        L = card["loudness"]
        diff = lambda a, b: _r(a - b, 2) if (a is not None and b is not None) else None
        out["loudnorm"] = dict(ln, diff_integrated=diff(L["integrated_lufs"], ln["integrated_lufs"]),
                               diff_true_peak=diff(L["true_peak_dbtp"], ln["true_peak_dbtp"]),
                               diff_lra=diff(L["lra_lu"], ln["lra_lu"]))
    _, _, err = _run([ff, "-hide_banner", "-nostdin", "-nostats", "-i", str(path), "-vn", "-map", "0:a:0",
                      "-af", "volumedetect", "-f", "null", "-"])
    mx, mean = re.search(r"max_volume: (-?[\d.]+) dB", err), re.search(r"mean_volume: (-?[\d.]+) dB", err)
    if mx and mean:
        L = card["loudness"]
        out["volumedetect"] = {"max_volume_db": float(mx.group(1)), "mean_volume_db": float(mean.group(1)),
                               "diff_sample_peak": _r(L["sample_peak_dbfs"] - float(mx.group(1)), 2),
                               "diff_rms": _r(L["rms_dbfs"] - float(mean.group(1)), 2)}
    # silencedetect は一人で回す（volumedetect と並べると 16bit に直されて、線の際の標本が変わる＝12/5 の実測：14 か所が 11 か所になった）
    _, _, err = _run([ff, "-hide_banner", "-nostdin", "-nostats", "-i", str(path), "-vn", "-map", "0:a:0",
                      "-af", "silencedetect=noise=%gdB:d=%g" % (thr_db, min_sec), "-f", "null", "-"])
    st = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", err)]
    en = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", err)]
    dur = card["duration_sec"]
    iv = [[_r(max(a, 0.0), 3), _r(en[i] if i < len(en) else dur, 3)] for i, a in enumerate(st)]
    mine = card["silence"]["intervals"]
    out["silencedetect"] = {"intervals": iv, "count": len(iv), "fuda_count": len(mine),
                            "max_edge_diff_sec": _r(max([abs(a[0] - b[0]) for a, b in zip(iv, mine)] + [abs(a[1] - b[1]) for a, b in zip(iv, mine)] + [0.0]), 4) if len(iv) == len(mine) else None,
                            "head_sec": iv[0][1] if iv and iv[0][0] <= 0.005 else 0.0,
                            "tail_sec": _r(dur - iv[-1][0], 3) if iv and abs(iv[-1][1] - dur) <= 0.02 else 0.0}
    return out


def _yomi(c):
    """札を、そのまま読める短い文に。"""
    L, S, P, V, T = c["loudness"], c["silence"], c["loop_seam"], c["voice"], c["tempo"]
    y = ["長さ %.2f 秒・%s・%d Hz・%s。" % (c["duration_sec"], c["format"]["codec"], c["format"]["sample_rate"], c["stereo"]["verdict"])]
    if S["all_silent"]:
        y.append("全部が無音（%.0f dBFS より下）。" % S["threshold_dbfs"])
        return y
    if L["integrated_lufs"] is not None:
        y.append("大きさは統合 %.1f LUFS・真のピーク %.1f dBTP・幅（LRA）%s。" % (L["integrated_lufs"], L["true_peak_dbtp"], "%.1f LU" % L["lra_lu"] if L["lra_lu"] is not None else "は短くて出さない"))
    else:
        y.append("短くて LUFS は測れない。全体の RMS %.1f dBFS・真のピーク %s dBTP。" % (L["rms_dbfs"], "%.1f" % L["true_peak_dbtp"] if L["true_peak_dbtp"] is not None else "?"))
    if L["true_peak_dbtp"] is not None and L["true_peak_dbtp"] > 0.0:
        y.append("真のピークが 0 dBTP を越えている（そのまま流すと割れる事がある）。")
    naka = [iv for iv in S["intervals"] if iv[0] > 0.0 and iv[1] < c["duration_sec"] - 0.005]
    y.append("頭の無音 %.0f ms・終わりの無音 %.0f ms・途中の無音（%.1f 秒以上）は %d か所。" % (S["head_sec"] * 1000, S["tail_sec"] * 1000, S["min_sec"], len(naka)))
    y.append("ループ：%s。%s" % (P["verdict"], "／".join(P["reasons"])))
    y.append("声：%s%s。" % (V["verdict"], "「%s」" % V["text"] if V["text"] else ""))
    if T["bpm"] is not None:
        y.append("テンポ：およそ %.0f BPM（確からしさ %.2f・自前の粗い見積もり）。" % (T["bpm"], T["confidence"]))
    else:
        y.append("テンポ：出していない（%s）。" % (T["note"] or "測れない"))
    return y


def make_card(path, ear="default", thr_db=SILENCE_DB, min_sec=SILENCE_MIN_SEC, terasu=False):
    """音のファイル一つ → 札（dict）。ear＝"default"（--mimi か環境変数で差し込まれた音声認識。無ければ聞かない）・
    None（聞かない）・自分の関数（int16・16kHz・モノラルの numpy 配列 → 字）。"""
    info = probe(path)
    m = decode_and_measure(path, info, thr_db, min_sec)
    rate, n = m["rate"], m["n"]
    if n == 0:
        raise RuntimeError("音が一つもほどけなかった")
    dur = n / rate
    rms_db = db(float(np.sum(m["power"] * np.diff(np.append(np.arange(0, n, m["hop"]), n)))) / n)
    sil, start, end = silence_block(m, thr_db, min_sec)
    i = m["ebur_i"]
    lufs_ok = i is not None and np.isfinite(i) and i > -70.0
    loud = {
        "integrated_lufs": _r(i, 1) if lufs_ok else None,
        "true_peak_dbtp": _r(m["ebur_tp"], 1) if (m["ebur_tp"] is not None and np.isfinite(m["ebur_tp"])) else None,
        "lra_lu": _r(m["ebur_lra"], 1) if (lufs_ok and dur >= LRA_MIN_SEC) else None,
        "sample_peak_dbfs": _r(db_amp(m["sample_peak"]), 2),
        "rms_dbfs": _r(rms_db, 2),
        "source": "integrated_lufs・true_peak_dbtp・lra_lu＝ffmpeg の ebur128（peak=true・0.1 刻み）／sample_peak_dbfs・rms_dbfs＝numpy（全部の道・全部の長さ）",
        "note": None if lufs_ok else ("無音なので測れない" if sil["all_silent"] else "LUFS は測れない（0.4 秒の窓が一つも入らないほど短いか、-70 LUFS より小さい）。大きさは rms_dbfs と真のピークで見る。"),
    }
    if lufs_ok and dur < LRA_MIN_SEC:
        loud["note"] = ("短い音（%.0f 秒未満）なので LRA は出していない（3 秒の窓で測る数で、ebur128 は窓が埋まる前の値も数えて大きく出る＝12/5 の実測：3.35 秒の爆発音で ebur128 20.7／loudnorm 2.7）。"
                        "統合 LUFS は ebur128 の数（短い・消えていく音では loudnorm の測りが 0.8〜1.4 LU 小さく出たが、numpy で組んだ BS.1770 の計算は ebur128 と合った＝12/5 の実測）。" % LRA_MIN_SEC)
    if ear == "default":
        ear = default_ear()
    card = {
        "fuda_version": FUDA_VERSION,
        "tool": "oto_no_fuda.py",
        "measured_at": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "file": os.path.basename(str(path)),
        "asset_id": os.path.splitext(os.path.basename(str(path)))[0],
        "format": {"codec": info["codec"], "sample_rate": rate, "channels": info["channels"], "channel_layout": info["channel_layout"],
                   "bitrate_kbps": info["bitrate_kbps"], "has_video": info["has_video"]},
        "duration_sec": _r(dur, 3),
        "container_duration_sec": _r(info["container_duration_sec"], 2),
        "loudness": loud,
        "silence": sil,
        "loop_seam": loop_block(m, start, end, sil, rms_db),
        "stereo": stereo_block(m, info),
        "voice": voice_block(path, start / rate, end / rate, ear),
        "tempo": tempo_block(m),
        "mood_words": [],
        "mood_note": "今回は作らない（欄だけ）。",
    }
    card["yomi"] = _yomi(card)
    if terasu:
        card["cross_check"] = cross_check(path, card, thr_db, min_sec)
    return card


def write_json(card, path):
    """BOM なしの UTF-8 で書く。"""
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(card, f, ensure_ascii=False, indent=2)
        f.write("\n")


def main(argv=None):
    ap = argparse.ArgumentParser(description="音の札：音の素材を、聞こえない AI が読める字と数にする")
    ap.add_argument("files", nargs="+", help="音か動画のファイル（いくつでも）")
    ap.add_argument("--json", default=None, help="札を書く紙（ファイルが一つの時だけ）")
    ap.add_argument("--yoko", action="store_true", help="台帳の横（_metadata\\oto_no_fuda\\）に <ファイル名>.fuda.json で置く")
    ap.add_argument("--mimi", default=None, help="声の試し聞きに使う音声認識（モジュール:関数。int16・16kHz・モノラルの numpy 配列を受けて字を返す関数）。無ければ voice は「聞いていない」")
    ap.add_argument("--koe-nashi", action="store_true", help="声の試し聞きを飛ばす")
    ap.add_argument("--terasu", action="store_true", help="ffmpeg の別の測り方と照らして cross_check に書く")
    ap.add_argument("--muon", type=float, default=SILENCE_DB, help="無音の線（dBFS・既定 -60）")
    ap.add_argument("--muon-byou", type=float, default=SILENCE_MIN_SEC, help="無音の区間に載せる長さ（秒・既定 0.3）")
    a = ap.parse_args(argv)
    for f in (sys.stdout, sys.stderr):
        try:
            f.reconfigure(encoding="utf-8")
        except Exception:
            pass
    if a.mimi:
        global _ear, _ear_spec
        _ear, _ear_spec = None, a.mimi
    if a.json and len(a.files) != 1:
        print("× --json はファイルが一つの時だけ（いくつも渡す時は --yoko か、画面へ）", file=sys.stderr)
        return 2
    cards, rc = [], 0
    for path in a.files:
        try:
            c = make_card(path, ear=None if a.koe_nashi else "default", thr_db=a.muon, min_sec=a.muon_byou, terasu=a.terasu)
        except (FileNotFoundError, RuntimeError) as e:
            print("×", os.path.basename(str(path)), "：", e, file=sys.stderr)
            rc = 1
            continue
        cards.append(c)
        if a.yoko:
            os.makedirs(YOKO, exist_ok=True)
            out = os.path.join(YOKO, c["asset_id"] + ".fuda.json")
            write_json(c, out)
            print("書いた:", out, file=sys.stderr)
    if a.json and cards:
        write_json(cards[0], a.json)
        print("書いた:", a.json, file=sys.stderr)
    elif not a.yoko and cards:
        json.dump(cards[0] if len(a.files) == 1 else cards, sys.stdout, ensure_ascii=False, indent=2)
        sys.stdout.write("\n")
    return rc


if __name__ == "__main__":
    sys.exit(main())
