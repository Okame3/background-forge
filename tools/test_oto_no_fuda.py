# -*- coding: utf-8 -*-
"""音の札の小さな試験。音は全部、ffmpeg で作る合成の音（sine と無音）・名前は明白なダミー。音声認識は偽物を渡す（本物は使わない）。

  python tools\\test_oto_no_fuda.py
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import oto_no_fuda as fuda

PI2 = "2*PI"


def make(d, name, expr, sec, rate=48000, stereo=False):
    """aevalsrc の式で、ダミーの wav を作る。"""
    path = os.path.join(d, name)
    exprs = (expr + "|" + expr) if stereo else expr
    r = subprocess.run([fuda.ffmpeg_path(), "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "lavfi",
                        "-i", "aevalsrc=exprs='%s':d=%s:s=%d" % (exprs, sec, rate), path], stderr=subprocess.PIPE)
    assert r.returncode == 0, r.stderr.decode("utf-8", "replace")
    return path


class OtoNoFudaTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="dummy_oto_no_fuda_")
        cls.d = cls.tmp.name

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def card(self, name, expr, sec, **kw):
        ear = kw.pop("ear", None)
        return fuda.make_card(make(self.d, name, expr, sec, **kw), ear=ear)

    def test_sine_no_ookisa(self):
        """EBU の物差し：1kHz・-23 dBFS の sine を左右に入れると -23.0 LUFS（ffmpeg に頼らない、分かっている答え）。"""
        c = self.card("dummy_sine_stereo.wav", "0.0707946*sin(%s*1000*t)" % PI2, 5, stereo=True)
        self.assertAlmostEqual(c["duration_sec"], 5.0, places=2)
        self.assertEqual((c["format"]["sample_rate"], c["format"]["channels"]), (48000, 2))
        self.assertAlmostEqual(c["loudness"]["integrated_lufs"], -23.0, delta=0.2)
        self.assertAlmostEqual(c["loudness"]["true_peak_dbtp"], -23.0, delta=0.3)
        self.assertAlmostEqual(c["loudness"]["sample_peak_dbfs"], -23.0, delta=0.1)
        self.assertAlmostEqual(c["loudness"]["rms_dbfs"], -26.01, delta=0.1)
        self.assertIsNone(c["loudness"]["lra_lu"])          # 10 秒未満は LRA を出さない
        self.assertIn("中身はモノラル", c["stereo"]["verdict"])
        # 切りのよい周期で終わる sine は、そのまま継げる
        self.assertEqual(c["loop_seam"]["verdict_code"], "ok")
        self.assertGreater(c["loop_seam"]["as_is"]["waveform_corr"], 0.99)
        self.assertEqual(c["silence"]["intervals"], [])

    def test_atama_to_owari_no_muon(self):
        """頭 0.5 秒・終わり 1.0 秒の無音。削れば継げる。"""
        c = self.card("dummy_muon_hasami.wav", "if(between(t,0.5,2.5)*lt(t,2.5),0.2*sin(%s*1000*t),0)" % PI2, 3.5)
        s = c["silence"]
        self.assertAlmostEqual(s["head_sec"], 0.5, delta=0.005)
        self.assertAlmostEqual(s["tail_sec"], 1.0, delta=0.005)
        self.assertEqual(len(s["intervals"]), 2)
        self.assertFalse(s["all_silent"])
        self.assertEqual(c["loop_seam"]["verdict_code"], "trim")
        self.assertEqual(c["stereo"]["verdict"], "モノラル（道が一つ）")

    def test_tsugime_no_tobi(self):
        """山で始まって谷で終わる波（100Hz・1.005 秒）は、継ぎ目で波形が跳ぶ。"""
        c = self.card("dummy_tobi.wav", "0.5*cos(%s*100*t)" % PI2, 1.005)
        a = c["loop_seam"]["as_is"]
        self.assertGreater(a["jump"], 0.9)
        self.assertGreater(a["jump_ratio"], 50)
        self.assertEqual(c["loop_seam"]["verdict_code"], "ng")

    def test_kiete_iku_owari(self):
        """消えていく一発の音は、ループ向きではない。"""
        c = self.card("dummy_kieru.wav", "0.5*exp(-5*t)*sin(%s*440*t)" % PI2, 2)
        self.assertEqual(c["loop_seam"]["verdict_code"], "ng")
        self.assertTrue(any("消えていく" in r for r in c["loop_seam"]["reasons"]))

    def test_zenbu_muon(self):
        c = self.card("dummy_zenbu_muon.wav", "0", 1)
        self.assertTrue(c["silence"]["all_silent"])
        self.assertIsNone(c["loudness"]["integrated_lufs"])
        self.assertEqual(c["voice"]["guess"], "none")

    def test_mijikai_oto(self):
        """0.2 秒の音は LUFS が出ない（null と訳）。RMS とピークは出る。"""
        c = self.card("dummy_mijikai.wav", "0.5*sin(%s*1000*t)" % PI2, 0.2, rate=44100)
        self.assertIsNone(c["loudness"]["integrated_lufs"])
        self.assertTrue(c["loudness"]["note"])
        self.assertAlmostEqual(c["loudness"]["rms_dbfs"], -9.03, delta=0.1)
        self.assertAlmostEqual(c["loudness"]["sample_peak_dbfs"], -6.02, delta=0.1)
        self.assertAlmostEqual(c["duration_sec"], 0.2, places=2)

    def test_tempo(self):
        """0.5 秒ごとの短い音（120 BPM）。雑音の無い一定の音は、拍なし。"""
        c = self.card("dummy_click_120.wav", "0.5*sin(%s*880*t)*lt(mod(t,0.5),0.05)" % PI2, 12)
        self.assertAlmostEqual(c["tempo"]["bpm"], 120.0, delta=3.0)
        c = self.card("dummy_ittei.wav", "0.2*sin(%s*440*t)" % PI2, 10)
        self.assertIsNone(c["tempo"]["bpm"])

    def test_koe_wa_nise_no_mimi(self):
        """声の欄：偽物の耳で、字が出た／短い字だけ／出ない、の三つ。"""
        expr = "0.2*sin(%s*440*t)" % PI2
        c = self.card("dummy_koe_a.wav", expr, 2, ear=lambda x: "これはダミーの声です")
        self.assertEqual(c["voice"]["guess"], "voice")
        c = self.card("dummy_koe_b.wav", expr, 2, ear=lambda x: "はい")
        self.assertEqual(c["voice"]["guess"], "unclear")
        c = self.card("dummy_koe_c.wav", expr, 30, ear=lambda x: "")
        self.assertEqual(c["voice"]["guess"], "none")
        self.assertEqual(len(c["voice"]["listened"]), 3)
        # 三つの窓に短い字が一つずつ出ても、足して声にしない
        self.assertEqual(fuda.voice_block(make(self.d, "dummy_koe_c.wav", expr, 30), 0.0, 30.0, lambda x: "はい")["guess"], "unclear")
        self.assertIsNotNone(c["loudness"]["lra_lu"])       # 10 秒以上は LRA が出る

    def test_koe_wa_sashikomi_guchi(self):
        """音声認識を差し込まなければ「聞いていない」（声が無い、とは書かない）。差し込み口は「モジュール:関数」で読める。"""
        path = make(self.d, "dummy_koe_d.wav", "0.2*sin(%s*440*t)" % PI2, 2)
        os.environ.pop("OTO_NO_FUDA_MIMI", None)
        fuda._ear, fuda._ear_spec = None, None
        c = fuda.make_card(path)                              # ear="default"・何も差し込んでいない
        self.assertEqual(c["voice"]["guess"], "not_listened")
        self.assertTrue(c["voice"]["verdict"].startswith("聞いていない"))
        self.assertTrue(any("声：聞いていない" in y for y in c["yomi"]))
        # 差し込み口：一時フォルダに置いたダミーのモジュールの関数を読む
        with open(os.path.join(self.d, "dummy_mimi_mod.py"), "w", encoding="utf-8") as f:
            f.write("def kiku(x):\n    return 'これはダミーの声です'\n")
        sys.path.insert(0, self.d)
        try:
            ear = fuda.load_ear("dummy_mimi_mod:kiku")
            self.assertTrue(callable(ear))
            self.assertEqual(fuda.make_card(path, ear=ear)["voice"]["guess"], "voice")
            fuda._ear, fuda._ear_spec = None, "dummy_mimi_mod:kiku"
            self.assertEqual(fuda.make_card(path)["voice"]["guess"], "voice")
            # 読めない差し込みは、落ちずに「聞いていない（訳）」
            fuda._ear, fuda._ear_spec = None, "dummy_mimi_nai:kiku"
            c = fuda.make_card(path)
            self.assertEqual(c["voice"]["guess"], "not_listened")
            self.assertIn("音声認識を読めない", c["voice"]["verdict"])
        finally:
            sys.path.remove(self.d)
            fuda._ear, fuda._ear_spec = None, None

    def test_seam_numpy(self):
        """継ぎ目の数だけ（numpy）。同じ波の続きは跳ばない・大きさが違えば差が出る。"""
        t = np.arange(4800) / 48000.0
        w = 0.3 * np.sin(2 * np.pi * 200 * t)
        s = fuda.seam(w[:2400], w[2400:])
        self.assertLessEqual(s["jump_ratio"], 1.01)
        self.assertAlmostEqual(s["level_diff_db"], 0.0, delta=0.1)
        s = fuda.seam(w[:2400], 0.1 * w[2400:])
        self.assertAlmostEqual(s["level_diff_db"], -20.0, delta=0.1)

    def test_cli_json_to_terasu(self):
        """紙に書く（BOM なし）・ffmpeg の別の測り方（loudnorm・volumedetect・silencedetect）と合う。"""
        path = make(self.d, "dummy_cli.wav", "if(lt(t,3),0.1*sin(%s*1000*t),0)" % PI2, 4, stereo=True)
        out = os.path.join(self.d, "dummy_cli.fuda.json")
        self.assertEqual(fuda.main([path, "--json", out, "--koe-nashi", "--terasu"]), 0)
        with open(out, "rb") as f:
            raw = f.read()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        c = json.loads(raw.decode("utf-8"))
        x = c["cross_check"]
        self.assertLess(abs(x["loudnorm"]["diff_integrated"]), 0.3)
        self.assertLess(abs(x["loudnorm"]["diff_true_peak"]), 0.3)
        self.assertLess(abs(x["volumedetect"]["diff_sample_peak"]), 0.2)
        self.assertLess(abs(x["volumedetect"]["diff_rms"]), 0.2)
        self.assertEqual(x["silencedetect"]["count"], x["silencedetect"]["fuda_count"])
        self.assertAlmostEqual(x["silencedetect"]["tail_sec"], c["silence"]["tail_sec"], delta=0.02)
        self.assertEqual(fuda.main([os.path.join(self.d, "dummy_nai.wav"), "--koe-nashi"]), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
