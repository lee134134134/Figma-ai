#!/usr/bin/env python3
"""Sana 0.6B CPU 基准：一次加载，多配置出图，记录单张耗时与峰值内存。

用法：
  .venv-sana/bin/python scripts/sana_benchmark.py --out-dir /tmp/sana_bench
"""
import argparse
import json
import os
import resource
import time

CONFIGS = [(512, 512, 8), (512, 512, 12), (512, 512, 20), (768, 768, 12), (1024, 1024, 12)]

PROMPT = "modern SaaS landing page hero illustration, flat vector style, blue purple gradient, clean minimal, no text"
NEGATIVE = "text, watermark, logo, ui, low quality, blurry"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default=os.getenv('IMAGE_GEN_MODEL', 'Efficient-Large-Model/Sana_600M_512px_diffusers'))
    ap.add_argument('--out-dir', default='/tmp/sana_bench')
    ap.add_argument('--threads', type=int, default=int(os.getenv('IMAGE_GEN_THREADS', '8')))
    args = ap.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)

    import torch
    from diffusers import SanaPipeline

    torch.set_num_threads(args.threads)
    t0 = time.time()
    pipe = SanaPipeline.from_pretrained(args.model, torch_dtype=torch.float32).to('cpu')
    pipe.set_progress_bar_config(disable=True)
    load_s = time.time() - t0
    print(json.dumps({'load_s': round(load_s, 1)}), flush=True)

    results = []
    for width, height, steps in CONFIGS:
        generator = torch.Generator(device='cpu').manual_seed(42)
        t0 = time.time()
        image = pipe(
            prompt=PROMPT,
            negative_prompt=NEGATIVE,
            width=width,
            height=height,
            num_inference_steps=steps,
            guidance_scale=4.5,
            generator=generator,
        ).images[0]
        gen_s = time.time() - t0
        out = os.path.join(args.out_dir, f'sana_{width}x{height}_s{steps}.jpg')
        image.convert('RGB').save(out, 'JPEG', quality=80)
        row = {
            'width': width,
            'height': height,
            'steps': steps,
            'gen_s': round(gen_s, 1),
            'peak_rss_mb': round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 / 1024, 1),
            'out': out,
        }
        results.append(row)
        print(json.dumps(row, ensure_ascii=False), flush=True)

    print('SUMMARY ' + json.dumps({'load_s': round(load_s, 1), 'runs': results}, ensure_ascii=False))


if __name__ == '__main__':
    main()
