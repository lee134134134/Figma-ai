#!/usr/bin/env python3
"""Sana 0.6B（CPU）文生图 CLI：给 DesignDoc 中无 src 的大 image 节点补素材。

用法示例：
  .venv-sana/bin/python scripts/sana_generate.py \
      --prompt "落地页 hero 插画，扁平风格，蓝紫渐变" \
      --negative "文字, 水印, logo, UI" \
      --width 512 --height 512 --steps 12 --seed 42 --out hero.jpg

说明：CPU 推理，单张几十秒到几分钟；失败时调用方保留渐变占位，不阻塞设计稿生成。
"""
import argparse
import os
import time


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--prompt', required=True)
    p.add_argument('--negative', default='文字, 水印, logo, UI, low quality, blurry')
    p.add_argument('--width', type=int, default=512)
    p.add_argument('--height', type=int, default=512)
    p.add_argument('--steps', type=int, default=12)
    p.add_argument('--guidance', type=float, default=4.5)
    p.add_argument('--seed', type=int, default=42)
    p.add_argument('--model', default=os.getenv('IMAGE_GEN_MODEL', 'Efficient-Large-Model/Sana_600M_512px_diffusers'))
    p.add_argument('--out', required=True, help='输出路径（.jpg/.jpeg 时按 q80 存 JPEG）')
    return p.parse_args()


def main() -> None:
    args = parse_args()
    import torch
    from diffusers import SanaPipeline

    torch.set_num_threads(int(os.getenv('IMAGE_GEN_THREADS', '8')))
    # Intel Mac 无 MPS/CUDA：fp32 在 CPU 上最稳，fp16 无收益
    t0 = time.time()
    pipe = SanaPipeline.from_pretrained(args.model, torch_dtype=torch.float32)
    pipe = pipe.to('cpu')
    pipe.set_progress_bar_config(disable=True)
    load_s = time.time() - t0

    generator = torch.Generator(device='cpu').manual_seed(args.seed)
    t0 = time.time()
    image = pipe(
        prompt=args.prompt,
        negative_prompt=args.negative,
        width=args.width,
        height=args.height,
        num_inference_steps=args.steps,
        guidance_scale=args.guidance,
        generator=generator,
    ).images[0]
    gen_s = time.time() - t0

    out_dir = os.path.dirname(os.path.abspath(args.out))
    os.makedirs(out_dir, exist_ok=True)
    if args.out.lower().endswith(('.jpg', '.jpeg')):
        image.convert('RGB').save(args.out, 'JPEG', quality=80)
    else:
        image.save(args.out)
    print(f'[sana] {args.width}x{args.height} steps={args.steps} seed={args.seed} '
          f'load={load_s:.1f}s gen={gen_s:.1f}s out={args.out}')


if __name__ == '__main__':
    main()
