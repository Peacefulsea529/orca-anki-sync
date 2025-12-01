# Orca-Note Anki Sync Plugin

将 Orca-Note 中的笔记块同步到 Anki 抽认卡的插件，支持多种卡片类型和智能同步。

## 功能特性

- 🔄 **一键同步**：将标记为 `#card` 的笔记块快速同步到 Anki
- 🎯 **多种卡片类型**：支持 Basic、Cloze（填空题）和选择题
- 🗑️ **智能删除**：自动同步删除操作，保持笔记一致性
- 📊 **详细统计**：实时显示同步结果和统计信息
- ⚙️ **灵活配置**：可自定义 AnkiConnect URL、默认牌组等参数
- 🔔 **通知系统**：完善的通知和历史记录功能
- 📱 **浮动按钮**：可拖拽的快捷操作按钮，随时随地同步
- 🎨 **美观界面**：现代化的 UI 设计和流畅的交互体验

## 安装要求

- **Anki** 已安装并正在运行
- **AnkiConnect** 插件已安装（默认端口 8765）
- **Orca-Note** 编辑器
- **Node.js** 和 npm（用于编译）

## 快速开始

### 1. 安装插件

```bash
# 克隆仓库
git clone https://github.com/YOUR_USERNAME/orca-anki-sync.git

# 进入项目目录
cd orca-anki-sync

# 安装依赖
npm install

# 编译 TypeScript
npm run build

# 编译后的文件在 dist/index.js
```

### 2. 在 Orca-Note 中加载插件

将编译后的 `dist/index.js` 文件加载到 Orca-Note 插件系统中。

### 3. 配置 AnkiConnect

确保 Anki 正在运行，并且 AnkiConnect 插件已正确安装。默认配置为：
- AnkiConnect URL: `http://127.0.0.1:8765`
- 默认牌组: `Default`

## 使用方法

### 基本用法

在 Orca-Note 中创建笔记块，添加 `#card` 标签：

```markdown
# 什么是光合作用？ #card
```

### 指定牌组

使用 `#deck:牌组名` 语法指定目标牌组：

```markdown
# 牛顿第一定律 #card #deck:物理学
```

### 卡片类型

#### 1. Basic 卡片（正反两面）

**方式一：使用子块作为答案**
```markdown
# 中国的首都是哪里？ #card

北京
```

**方式二：使用 `::` 分隔问题和答案**
```markdown
# 中国的首都是哪里？::北京 #card
```

#### 2. Cloze 卡片（填空题）

使用 Anki 标准的 Cloze 语法：
```markdown
# 中国的首都是 {{c1::北京}} #card
```

#### 3. 选择题

创建任务列表作为选项，勾选正确答案：
```markdown
# 以下哪个是质数？ #card

- 4
- [x] 7
- 9
- 12
```

### 同步操作

1. **点击浮动按钮**：点击右下角的 📚 按钮，选择同步选项
2. **拖拽按钮**：长按并拖拽可移动按钮位置
3. **执行命令**：通过 Orca-Note 命令面板执行同步命令

### 可用命令

| 命令 | 功能 |
|------|------|
| `同步当前页面到Anki` | 同步当前页面的所有卡片 |
| `从Anki同步删除` | 删除 Anki 中已不存在的笔记 |
| `查看Anki同步历史` | 显示最近同步记录 |
| `查看通知历史` | 查看所有通知 |
| `显示插件配置` | 显示当前配置 |
| `修改插件配置` | 修改插件设置 |

## 配置

在 Orca-Note 中执行 `修改插件配置` 命令，可设置以下参数：

- **AnkiConnect URL**：AnkiConnect 服务的地址（默认：`http://127.0.0.1:8765`）
- **默认牌组**：未指定牌组时使用的默认牌组（默认：`Default`）
- **自动检查模板**：启动时自动检查并创建所需的 Anki 模板
- **通知历史上限**：保留的通知记录数量
- **同步历史上限**：保留的同步记录数量

## 项目结构

```
orca-anki-sync/
├── src/
│   └── index.ts          # 主程序源码（TypeScript）
├── dist/
│   └── index.js          # 编译后的插件文件
├── package.json          # 项目配置
├── tsconfig.json         # TypeScript 配置
├── .gitignore           # Git 忽略文件
└── README.md            # 说明文档
```

## 开发

### 环境准备

```bash
# 安装依赖
npm install
```

### 编译

```bash
# 运行 TypeScript 编译
npm run build
```

### 开发建议

- 修改源代码后需要重新编译才能生效
- 使用 `console.log` 进行调试，日志会显示在浏览器控制台
- 可以通过修改 `pluginConfig.enableModelCheck` 禁用模板检查以加快开发速度

## 技术实现

本插件使用以下技术：

- **TypeScript**：提供类型安全的开发体验
- **AnkiConnect API**：与 Anki 通信的桥梁
- **Orca-Note Plugin API**：集成到 Orca-Note 编辑器
- **DOM 操作**：创建浮动按钮和自定义通知
- **LocalStorage**：持久化插件配置

## 常见问题

### Q: 同步失败，提示无法连接到 Anki
**A**: 
1. 确保 Anki 正在运行
2. 检查 AnkiConnect 插件是否已安装并启用
3. 确认配置中的 URL 正确（默认：`http://127.0.0.1:8765`）
4. 检查防火墙设置，允许 Anki 的端口通信

### Q: 同步后卡片没有出现在预期牌组
**A**:
1. 检查笔记块是否包含 `#deck:牌组名` 标签
2. 确认牌组名称在 Anki 中存在（插件会自动创建缺失的牌组）
3. 查看插件配置中的默认牌组设置

### Q: 选择题模板创建失败
**A**:
1. 确保 AnkiConnect 有创建模板的权限
2. 手动在 Anki 中创建名为 `选择题` 的模板
3. 模板字段需要包含：`id`, `question`, `options`, `answer`, `notes`

### Q: 浮动按钮位置无法保存
**A**:
1. 确保浏览器允许 Orca-Note 使用 LocalStorage
2. 检查是否有隐私插件阻止数据存储
3. 尝试清除 Orca-Note 的缓存后重新加载

## 贡献

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

## 许可证

本项目采用 MIT 许可证。详见 [LICENSE](LICENSE) 文件。

## 更新日志

### v1.0.0
- 支持 Basic、Cloze、选择题三种卡片类型
- 实现智能同步和删除功能
- 添加浮动按钮和二级菜单
- 完善的通知系统和历史记录
- 可拖拽的 UI 设计

---

**提示**：如果在使用过程中遇到问题，请检查浏览器控制台日志，或在 GitHub 上提交 Issue。