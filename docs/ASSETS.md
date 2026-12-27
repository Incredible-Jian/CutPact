# 样片、语音与演示素材

示例“青柚气泡水 · 夏日分享装”是为了测试审片能力而编写的虚构广告。YUZU 字样、39 元或 59 元的价格、避用词和商单均为情景设定，不代表实际售卖、代言或客户合作。

| 内容 | 来源与用途 |
|---|---|
| [三版原样片与商单](../examples) | 为本项目制作。两张 AI 商品图、排版、动态贴片与本地合成的中文口播，没有第三方广告剪辑、真人肖像或音乐录音 |
| [工作台示例](../web/public/showcase) | [构建脚本](../scripts/build_demo.py)对三版 MP4 实跑代理转码、图像识别、语音转写和规则判定。结果中带原片 SHA-256，截取被引用的画面。再次运行可能有时间或推理差异 |
| [实验片段](../web/public/lab) | 从本项目合成生成器选择的四个解释样本，包含成功、失败和阴性情形。见 [生成脚本](../scripts/build_lab.py) |
| [逐帧补查记录](../web/public/replays) | [独立脚本](../scripts/build_replays.py)逐帧读取上面 7 支公开代理与实验片，一共 1,632 帧，仅供交互回放。示例审阅包展示的 F127 补查使用相同读数和真实帧，审核人及意见为模拟操作 |
| [界面截图](images) | Chrome 实拍静态交互演示，使用同一组虚构素材。未读取客户工作区 |
| 字体、图标和语音 | 界面使用本机系统字体栈及 Lucide 图标。合成器使用本机中文字体，未打包系统字库。示例配音使用 [hexgrad 的 Kokoro-82M-v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh)，经 sherpa-onnx 的 Kokoro 多语种模型本机合成，未克隆任何指定人物声音。模型权重不在仓库内 |

## 商品图的制作说明

使用 OpenAI 内置图像生成工具。先生成全景，再以第一张为参考生成同一产品的开罐微距镜头。最终价格、时间标签与片尾文案在排版阶段添加。以下为制作时的英文提示。模型输出有随机性，运行应用或复查实验不依赖重新生图。

<details>
<summary>全景原始提示</summary>

Create a single premium vertical 9:16 original studio product photo for a fictional summer citrus soda advertising campaign. One icy slim aluminium beverage can, visibly chilled, covered in glistening condensation. The elegant graphic wrap is dark forest green with a bold cream-colored abstract wave crossing the lower half, one large warm orange graphic sun, and only one custom typographic wordmark, exactly "YUZU", set in oversized tightly tracked sharp bold warm white sans serif. Absolutely no other text, no description, no price, no numbers, no people, no other brands. The upright can leans 9 degrees in mid-air above a dynamic splash of crystal sparkling water and natural freshly cut vivid yellow yuzu halves, one deep green leaf. Deep teal to vibrant jade green background with streaks of dramatic late afternoon sunlight. Photoreal luxury commercial macro photography, 85 mm product lens, glossy metal highlights, large frozen droplets, beautiful contrast and tiny imperfections. Composition: can totally visible in center, occupying around 48 percent height, readable logo; keep upper 20 percent clean dark forest teal background and bottom 20 percent darker out-of-focus water below to leave room for type to be added later. No frame or UI, no overlay text. Crisp, energetic, art directed.

</details>

<details>
<summary>参考图编辑提示</summary>

Use the attached product shot as design reference for a second advertising photograph in the same fictional YUZU campaign. Vertical 9:16 cinematic extreme macro, high angle POV of the opened silver tab and glistening top seam on the same deep-green can, crystal-clear soda bubbles and a few droplets jumping from the opening, the can filling the lower 60 percent of the frame. Focus on the tactile metal rim, micro condensation, and one small sliver of white logo on the can. A fresh half yuzu in soft focus behind, strong golden light from upper right and very dark teal background, with negative space in the top quarter. Premium commercial lighting and full bleed product photography. No hands, no people, no copy, labels, prices, numbers, graphic overlays, borders, or watermarks. Distinct angle and scale from the original full-product view.

</details>

涉及商业使用、字体、语音及再分发时，请查阅[权利与组件说明](../RIGHTS.md)。替换成真实商品前另行核对使用授权与产品事实。
