---
aside: false
---

# 🧪 实验台

选择浏览器直接执行的小模块，或用 RISC-V 64 容器体验完整的语言工具链。

## 浏览器模块

在[向量实验台](/playground/vector)拖动二维和三维向量，比较余弦与距离，逐层观察 HNSW 搜索，检查 SIMD 的四个通道怎样完成点积。页面只加载两个本地计算模块。

## Lang

以下每个页面对应一份 RISC-V 64 运行时资产。打开页面时只读取 manifest，显示工具版本和下载量。点击“启动容器”后，浏览器才会下载并校验 gzip 分片、启动环境。

- [JVM](/playground/jvm)：Java、Kotlin、Groovy、Scala、Clojure，共用 OpenJDK 与 JVM 工具链。
- [Node](/playground/node)：JavaScript、TypeScript、Pug、Sass、PostCSS 与前端验证工具。
- [Python](/playground/python)：CPython 与 pip。
- [C & C++](/playground/cpp)：GCC、G++ 与 Clang。
- [Go](/playground/go)：Go 编译器与基础工具链。
- [Rust](/playground/rust)：rustc 与 Cargo。
- [PHP](/playground/php)：PHP CLI。
- [Ruby](/playground/ruby)：Ruby、RubyGems 与 Bundler。

JVM 和 Node 实验台各自共用一份工具链，可在页面内切换语言示例。C# 当前没有经过验证的 Linux RISC-V 64 SDK，暂未提供实验台。
