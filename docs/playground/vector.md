---
aside: false
---

<script setup>
import VectorLab from '../.vitepress/theme/components/vector/VectorLab.vue'
</script>

# 向量实验台

拖动两个箭头，观察方向与长度如何改变分数。切换到近邻图，试着找回被漏掉的点，或查看四个 SIMD 通道怎样一起做点积。

<VectorLab />

## 试三个问题

1. **方向相同，为什么距离不为零？** 在「向量与距离」中选「同向」。两向量的余弦相似度为 1。勾选单位化后，比较 L1 和 L2 距离。再切换三维，改变视角，只观察投影的变化。
2. **为什么近似检索会漏掉最近的点？** 在「Top-K 与 HNSW」中选欧氏距离、K 为 5、M 为 3。点击「找一次漏召回」，逐步查看从上层入口到第 0 层的路径。把 ef 扩大到 24，比较召回率和距离计算次数。
3. **维度不是 4 的倍数会怎样？** 在「SIMD 点积」选择 10 维连续整数。两个批次合计 36，尾部还剩 9 和 10，正确结果为 55。换成 2,051 维与小数，核对绝对误差。

## 计算边界

| 部分 | 实际执行方式 |
| --- | --- |
| 点积、L1、L2 和向量长度 | 向同一页线性内存写入 float32，Wasm 标量模块用 float64 累加 |
| 余弦、夹角和单位化 | JavaScript 用标量模块的点积与范数计算余弦，并处理零向量，角度由反余弦得到 |
| 近邻图 | JavaScript 确定插入顺序、维护邻接表和搜索队列，逐次调用 Wasm 计算距离 |
| SIMD 点积 | 第二个 Wasm 模块用 f32x4 乘加与标量尾部。页面另行推演四个通道并核对输出 |

图中 48 个二维点由固定种子生成，方便重复同一场实验。构图按随机层级逐点插入，建图候选宽度为 18，每层选最近的 M 个邻居并添加反向连接。第 0 层每个点最多保留 2M 条出边，上层最多 M 条。超出限制时按距离裁剪，图中同一对点的连线合并展示。查询上层贪心下降，在底层用 ef 控制候选宽度。教学实现采用小型有序队列，省略多样性选邻和磁盘存储。算法背景见 [HNSW 论文](https://arxiv.org/abs/1603.09320)。

示意图不加载电影数据。真实向量的程序与数据库实测分别见 [Hello Lang 电影向量](https://github.com/xy2401/hello-lang/blob/main/docs/matrix/vector-movies.md) 与 [Hello SQL 电影检索](https://github.com/xy2401/hello-sql/blob/main/docs/matrix/vector-benchmark.md)。

## 查看模块源码

两个模块共 408 字节，使用 WABT 1.0.36 编译。导入模块时通过 [WebAssembly.validate](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/validate_static) 检查 SIMD。浏览器不支持时仍可执行标量计算，SIMD 输出显示为未执行。执行模式与实际硬件加速比需要分别验证。

::: details 标量模块 · metrics.wat
<<< ../../demos/vector/metrics.wat
:::

::: details 四通道点积 · simd.wat
<<< ../../demos/vector/simd.wat
:::

已安装 `wat2wasm` 的开发环境可在 Hello WASM 根目录运行 `npm run build:vectors -- --check`，将新产物与仓库内模块逐字节比较。运行 `node --test scripts/test-vectors.mjs` 可单独检查计算、投影和搜索过程。
