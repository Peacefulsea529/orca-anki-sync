// src/index.ts

// ---------------------------------------------------------
// 全局声明（精简版）
// ---------------------------------------------------------
declare global {
    const orca: any;
    interface Window {
        localStorage: Storage;
    }
}

// ---------------------------------------------------------
// 类型定义
// ---------------------------------------------------------
interface Block {
    id: string;
    text?: string;
    children?: string[];
    refs?: any[];
    properties?: any[];
    [key: string]: any;
}

interface SyncStats {
    total: number;
    created: number;
    updated: number;
    failed: number;
    skipped: number;
}

interface SyncHistoryEntry {
    timestamp: number;
    pageName: string;
    stats: SyncStats;
    type: 'sync' | 'delete';
}

interface NotificationHistoryEntry {
    timestamp: number;
    type: 'success' | 'error' | 'warning' | 'info';
    message: string;
    title: string;
    read: boolean;
}

interface PluginConfig {
    ankiUrl: string;
    defaultDeck: string;
    maxNotificationHistory: number;
    maxSyncHistory: number;
    enableModelCheck: boolean;
}

interface ButtonPosition {
    x: number;
    y: number;
}

// ---------------------------------------------------------
// 常量定义
// ---------------------------------------------------------
const NETWORK_IFRAME_ID = 'orca-anki-sync-iframe-final';
const STORAGE_KEY = 'orca-anki-sync-config';
const BUTTON_POSITION_KEY = 'orca-anki-sync-button-position';
const DEFAULT_CONFIG: PluginConfig = {
    ankiUrl: 'http://127.0.0.1:8765',
    defaultDeck: 'Default',
    maxNotificationHistory: 100,
    maxSyncHistory: 10,
    enableModelCheck: true
};

const notificationColors = {
    success: '#10b981',
    error: '#ef4444',
    warning: '#f59e0b',
    info: '#3b82f6'
} as const;

// ---------------------------------------------------------
// 模块级变量
// ---------------------------------------------------------
let networkLayerReady: boolean = false;
let networkLayerPromise: Promise<void> | null = null;
const syncHistory: SyncHistoryEntry[] = [];
const notificationHistory: NotificationHistoryEntry[] = [];
let pluginConfig: PluginConfig = { ...DEFAULT_CONFIG };
let isDragging = false;
let dragStartPos = { x: 0, y: 0 };
let buttonStartPos = { x: 0, y: 0 };

// ---------------------------------------------------------
// 命令处理函数
// ---------------------------------------------------------
async function syncCurrentPageCommand(): Promise<void> {
    try {
        await initNetworkLayer();
        await ensureAnkiModels();
        const stats = await syncCurrentPage();
        
        syncHistory.unshift({
            timestamp: Date.now(),
            pageName: (orca as any)?.state?.repo?.currentPage?.name || '未知页面',
            stats,
            type: 'sync'
        });
        if (syncHistory.length > pluginConfig.maxSyncHistory) syncHistory.pop();
        
        const msg = formatSyncMessage(stats);
        const msgType: 'success' | 'warning' = stats.failed > 0 ? 'warning' : 'success';
        
        notify(msg, msgType, {
            duration: stats.failed > 0 ? 10000 : 6000,
            title: 'Anki 同步完成',
            persistInHistory: true
        });
    } catch (e: any) {
        console.error("[Anki Sync 致命错误]", e);
        notify(`同步错误: ${e.message}`, "error", {
            duration: 8000,
            title: '同步失败',
            persistInHistory: true
        });
    }
}

async function syncDeletionsCommand(): Promise<void> {
    try {
        await initNetworkLayer();
        const deletionStats = await syncDeletionsFromAnki();
        
        syncHistory.unshift({
            timestamp: Date.now(),
            pageName: '删除同步',
            stats: {
                total: deletionStats.deleted,
                created: 0,
                updated: 0,
                failed: deletionStats.errors,
                skipped: 0
            },
            type: 'delete'
        });
        if (syncHistory.length > pluginConfig.maxSyncHistory) syncHistory.pop();
        
        const msg = `已删除: ${deletionStats.deleted} | 失败: ${deletionStats.errors}`;
        notify(msg, deletionStats.errors > 0 ? 'warning' : 'success', {
            duration: 6000,
            title: '删除同步完成',
            persistInHistory: true
        });
    } catch (e: any) {
        console.error("[Anki Sync 删除错误]", e);
        notify(`删除同步错误: ${e.message}`, "error", {
            duration: 8000,
            title: '删除失败',
            persistInHistory: true
        });
    }
}

async function setConfigCommand(): Promise<void> {
    try {
        const result = await createConfigDialog(pluginConfig.ankiUrl, pluginConfig.defaultDeck);
        
        if (result) {
            saveConfig({ 
                ankiUrl: result.url, 
                defaultDeck: result.deck 
            });
            notify("配置已更新", "success", { title: '配置管理' });
        }
    } catch (e: any) {
        // 用户取消操作时不显示错误
        if (e.message !== '用户取消') {
            notify(`配置更新失败: ${e.message}`, "error", { title: '配置管理' });
        }
    }
}

// ---------------------------------------------------------
// 配置管理系统
// ---------------------------------------------------------
function loadConfig(): PluginConfig {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            const stored = localStorage.getItem(STORAGE_KEY);
            if (stored) {
                const parsed = JSON.parse(stored);
                pluginConfig = { ...DEFAULT_CONFIG, ...parsed };
                console.log("[Config] 配置已从 localStorage 加载");
                return pluginConfig;
            }
        }
    } catch (e) {
        console.warn("[Config] 加载配置失败:", e);
    }
    pluginConfig = { ...DEFAULT_CONFIG };
    return pluginConfig;
}

function saveConfig(config: Partial<PluginConfig>): void {
    try {
        pluginConfig = { ...pluginConfig, ...config };
        if (typeof window !== 'undefined' && window.localStorage) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(pluginConfig));
            console.log("[Config] 配置已保存到 localStorage");
        }
    } catch (e: any) {
        console.error("[Config] 保存配置失败:", e);
        throw new Error("无法保存配置: " + e.message);
    }
}

function loadButtonPosition(): ButtonPosition | null {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            const stored = localStorage.getItem(BUTTON_POSITION_KEY);
            if (stored) {
                return JSON.parse(stored) as ButtonPosition;
            }
        }
    } catch (e) {
        console.warn("[Button Position] 加载位置失败:", e);
    }
    return null;
}

function saveButtonPosition(position: ButtonPosition): void {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            localStorage.setItem(BUTTON_POSITION_KEY, JSON.stringify(position));
            console.log("[Button Position] 位置已保存");
        }
    } catch (e: any) {
        console.error("[Button Position] 保存位置失败:", e);
    }
}

function showConfig(): void {
    const configText = `⚙️ 当前配置\n` +
        `═══════════════════════════\n` +
        `AnkiConnect URL: ${pluginConfig.ankiUrl}\n` +
        `默认牌组: ${pluginConfig.defaultDeck}\n` +
        `自动检查模板: ${pluginConfig.enableModelCheck ? '是' : '否'}\n` +
        `通知历史上限: ${pluginConfig.maxNotificationHistory} 条\n` +
        `同步历史上限: ${pluginConfig.maxSyncHistory} 条`;
    
    notify(configText, "info", {
        title: '插件配置',
        multiline: true,
        duration: 8000
    });
}

// ---------------------------------------------------------
// 增强通知系统
// ---------------------------------------------------------
function notify(msg: string, type: 'success' | 'error' | 'warning' | 'info' = 'success', options?: any): void {
    const defaultOptions = {
        duration: type === 'error' ? 8000 : 5000,
        title: 'Anki Sync',
        multiline: false,
        persistInHistory: true
    };
    
    const finalOptions = { ...defaultOptions, ...(options || {}) };
    const timestamp = Date.now();
    
    if ( finalOptions.persistInHistory) {
        const historyEntry: NotificationHistoryEntry = {
            timestamp: timestamp,
            type: type,
            message: msg,
            title: finalOptions.title,
            read: false
        };
        
        notificationHistory.unshift(historyEntry);
        if (notificationHistory.length > pluginConfig.maxNotificationHistory) {
            notificationHistory.pop();
        }
        console.log(`[Notification History] 已记录: ${finalOptions.title} - ${type}`);
    }
    
    if ((orca as any)?.notify) {
        try {
            (orca as any).notify(msg, type, {
                title: finalOptions.title,
                duration: finalOptions.duration
            });
            console.log(`[Notification System] ✅ 成功发送系统通知: ${type}`);
        } catch (e) {
            console.warn("[Notification System] ❌ orca.notify 调用失败:", e);
        }
    } else {
        console.warn("[Notification System] ⚠️ 系统通知API不存在 (orca.notify)");
        console.log("可用的orca对象:", orca ? Object.keys(orca as any) : {});
    }
    
    if (typeof document !== 'undefined') {
        createCustomNotification(msg, type, finalOptions);
        console.log(`[Notification Fallback] 使用DOM通知: ${type}`);
    } else {
        console.error("[Notification] 所有通知方式都不可用！");
        try {
            alert(`[${finalOptions.title}] ${msg}`);
        } catch (e) {
        }
    }
}

function createCustomNotification(msg: string, type: keyof typeof notificationColors, options: any): void {
    if (!document?.body) return;
    
    const oldNotif = document.getElementById('orca-anki-sync-notification');
    if (oldNotif) oldNotif.remove();

    const notification = document.createElement('div');
    notification.id = 'orca-anki-sync-notification';
    notification.style.cssText = `
        position: fixed;
        top: 40px;
        right: 20px;
        padding: 16px 20px;
        border-radius: 8px;
        color: white;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 14px;
        max-width: 400px;
        z-index: 10000;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        transition: all 0.3s ease;
        white-space: pre-line;
        line-height: 1.5;
    `;
    notification.style.backgroundColor = notificationColors[type] || notificationColors.info;

    const title = document.createElement('strong');
    title.textContent = options.title || 'Anki Sync';
    title.style.display = 'block';
    title.style.marginBottom = '8px';
    title.style.fontSize = '16px';
    notification.appendChild(title);

    const message = document.createElement('div');
    message.textContent = msg;
    notification.appendChild(message);

    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕';
    closeBtn.style.cssText = `
        position: absolute;
        top: 8px;
        right: 12px;
        background: none;
        border: none;
        color: white;
        font-size: 18px;
        cursor: pointer;
        padding: 0;
        line-height: 1;
    `;
    closeBtn.onclick = () => {
        notification.remove();
        markNotificationAsRead(Date.now());
    };
    notification.appendChild(closeBtn);

    document.body.appendChild(notification);

    setTimeout(() => {
        if (notification.parentNode) {
            notification.style.opacity = '0';
            notification.style.transform = 'translateY(-20px)';
            setTimeout(() => notification.remove(), 300);
        }
    }, options.duration);

    console.log(`[Notification DOM] 通知已显示: ${type}`);
}

function markNotificationAsRead(timestamp: number): void {
    const entry = notificationHistory.find(n => n.timestamp === timestamp);
    if (entry) {
        entry.read = true;
        console.log(`[Notification Read] 标记为已读: ${entry.title}`);
    }
}

function showNotificationHistory(): void {
    console.log(`[Notification History] 正在显示通知历史，共 ${notificationHistory.length} 条记录`);
    
    if ((orca as any)?.commands?.executeCommand) {
        try {
            (orca as any).commands.executeCommand('orca.showNotifications');
            console.log("✅ 已尝试打开系统通知面板");
            notificationHistory.forEach(n => n.read = true);
            return;
        } catch (e) {
            console.log("❌ 系统通知面板不可用:", e);
        }
    }

    if (notificationHistory.length === 0) {
        notify("暂无通知记录", "info", { title: '通知历史' });
        return;
    }

    let historyText = `📢 通知历史 (${notificationHistory.length} 条)\n`;
    historyText += `═══════════════════════════\n\n`;
    
    const unreadCount = notificationHistory.filter(n => !n.read).length;
    if (unreadCount > 0) {
        historyText += `🔔 未读: ${unreadCount} 条\n\n`;
    }

    for (const entry of notificationHistory.slice(0, 20)) {
        const time = new Date(entry.timestamp).toLocaleTimeString('zh-CN');
        const date = new Date(entry.timestamp).toLocaleDateString('zh-CN');
        const icon = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' }[entry.type];
        const readStatus = entry.read ? '✓' : '🔵';
        
        historyText += `${readStatus} ${icon} ${date} ${time} | ${entry.title}\n`;
        historyText += `   ${entry.message.replace(/\n/g, ' ')}\n\n`;
    }

    if (notificationHistory.length > 20) {
        historyText += `\n... 还有 ${notificationHistory.length - 20} 条历史记录\n`;
    }

    notify(historyText, "info", {
        duration: 20000,
        title: "通知历史",
        multiline: true
    });
    
    notificationHistory.forEach(n => n.read = true);
    console.log("[Notification History] 所有通知已标记为已读");
}

// ---------------------------------------------------------
// 自定义配置对话框
// ---------------------------------------------------------
function createConfigDialog(currentUrl: string, currentDeck: string): Promise<{ url: string, deck: string }> {
    return new Promise((resolve, reject) => {
        // 创建模态背景
        const overlay = document.createElement('div');
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.4);
            z-index: 10001;
            display: flex;
            align-items: center;
            justify-content: center;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        `;

        // 创建对话框
        const dialog = document.createElement('div');
        dialog.style.cssText = `
            background: white;
            border-radius: 12px;
            padding: 24px;
            width: 420px;
            box-shadow: 0 10px 30px rgba(0,0,0,0.3);
            animation: fadeInScale 0.2s ease-out;
        `;

        // 添加动画样式
        const style = document.createElement('style');
        style.textContent = `
            @keyframes fadeInScale {
                from { opacity: 0; transform: scale(0.95); }
                to { opacity: 1; transform: scale(1); }
            }
        `;
        document.head.appendChild(style);

        // 标题
        const title = document.createElement('h3');
        title.textContent = '修改插件配置';
        title.style.cssText = 'margin: 0 0 20px 0; font-size: 18px; color: #333; font-weight: 600;';

        // URL输入框
        const urlLabel = document.createElement('label');
        urlLabel.textContent = 'AnkiConnect URL:';
        urlLabel.style.cssText = 'display: block; margin-bottom: 5px; font-size: 14px; color: #555; font-weight: 500;';
        
        const urlInput = document.createElement('input');
        urlInput.type = 'text';
        urlInput.value = currentUrl;
        urlInput.placeholder = 'http://127.0.0.1:8765';
        urlInput.style.cssText = `
            width: 100%;
            padding: 10px;
            border: 1px solid #ddd;
            border-radius: 6px;
            margin-bottom: 15px;
            font-size: 14px;
            box-sizing: border-box;
            transition: border-color 0.2s;
        `;
        urlInput.addEventListener('focus', () => {
            urlInput.style.borderColor = '#3b82f6';
        });
        urlInput.addEventListener('blur', () => {
            urlInput.style.borderColor = '#ddd';
        });

        // Deck输入框
        const deckLabel = document.createElement('label');
        deckLabel.textContent = '默认牌组名称:';
        deckLabel.style.cssText = 'display: block; margin-bottom: 5px; font-size: 14px; color: #555; font-weight: 500;';
        
        const deckInput = document.createElement('input');
        deckInput.type = 'text';
        deckInput.value = currentDeck;
        deckInput.placeholder = 'Default';
        deckInput.style.cssText = `
            width: 100%;
            padding: 10px;
            border: 1px solid #ddd;
            border-radius: 6px;
            margin-bottom: 20px;
            font-size: 14px;
            box-sizing: border-box;
            transition: border-color 0.2s;
        `;
        deckInput.addEventListener('focus', () => {
            deckInput.style.borderColor = '#3b82f6';
        });
        deckInput.addEventListener('blur', () => {
            deckInput.style.borderColor = '#ddd';
        });

        // 按钮容器
        const buttonsDiv = document.createElement('div');
        buttonsDiv.style.cssText = 'display: flex; justify-content: flex-end; gap: 12px;';

        // 取消按钮
        const cancelBtn = document.createElement('button');
        cancelBtn.textContent = '取消';
        cancelBtn.style.cssText = `
            padding: 8px 16px;
            border: 1px solid #e0e0e0;
            background: #f5f5f5;
            border-radius: 6px;
            cursor: pointer;
            font-size: 14px;
            color: #666;
            transition: all 0.2s;
        `;
        cancelBtn.addEventListener('mouseover', () => {
            cancelBtn.style.background = '#e0e0e0';
        });
        cancelBtn.addEventListener('mouseout', () => {
            cancelBtn.style.background = '#f5f5f5';
        });

        // 确定按钮
        const okBtn = document.createElement('button');
        okBtn.textContent = '确定';
        okBtn.style.cssText = `
            padding: 8px 16px;
            border: none;
            background: #3b82f6;
            color: white;
            border-radius: 6px;
            cursor: pointer;
            font-size: 14px;
            font-weight: 500;
            transition: background 0.2s;
        `;
        okBtn.addEventListener('mouseover', () => {
            okBtn.style.background = '#2563eb';
        });
        okBtn.addEventListener('mouseout', () => {
            okBtn.style.background = '#3b82f6';
        });

        buttonsDiv.appendChild(cancelBtn);
        buttonsDiv.appendChild(okBtn);

        dialog.appendChild(title);
        dialog.appendChild(urlLabel);
        dialog.appendChild(urlInput);
        dialog.appendChild(deckLabel);
        dialog.appendChild(deckInput);
        dialog.appendChild(buttonsDiv);
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        // 聚焦第一个输入框
        urlInput.focus();
        urlInput.select();

        // 清理函数
        const cleanup = () => {
            overlay.remove();
            style.remove();
        };

        // 确定按钮事件
        const handleOK = () => {
            const url = urlInput.value.trim();
            const deck = deckInput.value.trim();
            
            if (!url) {
                // 空值提示
                urlInput.style.borderColor = '#ef4444';
                urlInput.style.animation = 'shake 0.3s';
                setTimeout(() => {
                    urlInput.style.animation = '';
                }, 300);
                return;
            }
            
            // URL格式简单验证
            if (!url.startsWith('http://') && !url.startsWith('https://')) {
                urlInput.style.borderColor = '#f59e0b';
                notify('URL格式不正确，应以 http:// 或 https:// 开头', 'warning', {
                    title: '输入验证'
                });
                return;
            }
            
            cleanup();
            resolve({ url, deck });
        };

        // 取消按钮事件
        const handleCancel = () => {
            cleanup();
            reject(new Error('用户取消'));
        };

        okBtn.onclick = handleOK;
        cancelBtn.onclick = handleCancel;

        // 点击背景取消
        overlay.onclick = (e) => {
            if (e.target === overlay) {
                handleCancel();
            }
        };

        // 键盘事件
        urlInput.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                deckInput.focus();
            }
        };

        deckInput.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleOK();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                handleCancel();
            }
        };
    });
}

// ---------------------------------------------------------
// Anki 模板管理
// ---------------------------------------------------------
async function checkAnkiModels(): Promise<{ missing: string[]; available: string[] }> {
    const requiredModels = ['Basic', 'Cloze', '选择题'];
    const available: string[] = [];
    const missing: string[] = [];
    
    try {
        const modelNames = await invokeAnki('modelNames', {}) as string[];
        for (const model of requiredModels) {
            if (modelNames.includes(model)) {
                available.push(model);
            } else {
                missing.push(model);
            }
        }
    } catch (e) {
        console.warn("[Model Check] 无法获取Anki模板列表:", e);
        throw new Error("无法连接到Anki，请确保Anki已启动且AnkiConnect插件已安装");
    }
    
    return { missing, available };
}

async function createMultipleChoiceModel(): Promise<void> {
    const model = {
        modelName: '选择题',
        inOrderFields: ['id', 'question', 'options', 'answer', 'notes'],
        css: `.card {
 font-family: Arial;
 font-size: 20px;
 text-align: center;
 color: black;
 background-color: white;
}
.question { font-size: 24px; margin-bottom: 20px; }
.options { text-align: left; margin: 20px auto; display: inline-block; }
.option { margin: 10px 0; }`,
        cardTemplates: [
            {
                Name: '选择题',
                Front: `<div class="question">{{question}}</div>
<div class="options">{{options}}</div>`,
                Back: `<div class="question">{{question}}</div>
<div class="options">{{options}}</div>
<hr>
<div class="answer"><strong>答案:</strong> {{answer}}</div>
<div class="notes">{{notes}}</div>`
            }
        ]
    };

    try {
        await invokeAnki('createModel', {
            modelName: model.modelName,
            inOrderFields: model.inOrderFields,
            css: model.css,
            cardTemplates: model.cardTemplates
        });
        console.log(`[Model] 成功创建模板: ${model.modelName}`);
        notify(`已自动创建Anki模板: 选择题`, "success", { title: '模板管理', duration: 5000 });
    } catch (e: any) {
        console.error(`[Model] 创建模板失败:`, e);
        throw new Error(`无法创建选择题模板: ${e.message}`);
    }
}

async function ensureAnkiModels(): Promise<void> {
    if (!pluginConfig.enableModelCheck) {
        console.log("[Model] 模板检查已禁用");
        return;
    }

    try {
        const { missing, available } = await checkAnkiModels();
        console.log(`[Model] 可用模板: ${available.join(', ')}`);
        
        if (missing.length > 0) {
            console.warn(`[Model] 缺失模板: ${missing.join(', ')}`);
            
            if (missing.includes('选择题')) {
                notify(`检测到缺失模板: 选择题\n正在自动创建...`, "warning", {
                    title: '模板检查',
                    duration: 5000,
                    multiline: true
                });
                await createMultipleChoiceModel();
            }
            
            const { missing: stillMissing } = await checkAnkiModels();
            if (stillMissing.includes('Basic') || stillMissing.includes('Cloze')) {
                throw new Error(`Anki缺少内置模板: ${stillMissing.join(', ')}\n请检查Anki安装`);
            }
        }
        
        console.log("[Model] 所有模板检查完成");
    } catch (e) {
        console.error("[Model] 模板检查失败:", e);
        throw e;
    }
}

// ---------------------------------------------------------
// 生命周期函数
// ---------------------------------------------------------
export async function load(pluginName: string): Promise<void> {
    console.log(`Plugin ${pluginName} loaded.`);
    
    loadConfig();
    
    console.log("=== Orca API 可用性检测 ===");
    console.log("orca.notify:", (orca as any)?.notify ? "✅ 存在" : "❌ 不存在");
    console.log("orca.commands:", (orca as any)?.commands ? "✅ 存在" : "❌ 不存在");
    console.log("=== 检测结束 ===");

    try {
        await initNetworkLayer();
        console.log("[Anki Sync] 网络层初始化完成");
        await ensureAnkiModels();
    } catch (e: any) {
        notify(`初始化失败: ${e.message}`, "error", { duration: 8000 });
    }

    (orca as any).commands?.registerEditorCommand('orca-anki-sync.start', syncCurrentPageCommand, undefined, { label: '同步当前页面到Anki' });
    (orca as any).commands?.registerEditorCommand('orca-anki-sync.delete', syncDeletionsCommand, undefined, { label: '从Anki同步删除' });
    (orca as any).commands?.registerEditorCommand('orca-anki-sync.view-history', () => {
        showSyncHistory();
    }, undefined, { label: '查看Anki同步历史' });
    (orca as any).commands?.registerEditorCommand('orca-anki-sync.view-notifications', () => {
        showNotificationHistory();
    }, undefined, { label: '查看通知历史' });
    (orca as any).commands?.registerEditorCommand('orca-anki-sync.config', () => {
        showConfig();
    }, undefined, { label: '显示插件配置' });
    (orca as any).commands?.registerEditorCommand('orca-anki-sync.set-config', setConfigCommand, undefined, { label: '修改插件配置' });

    notify("Anki Sync 插件已加载完成", "info", {
        duration: 5000,
        title: 'Anki Sync 已就绪',
        persistInHistory: false
    });
    
    console.log("[Anki Sync] 所有命令已注册完成");
    
    // 创建可拖动的浮动按钮
    injectFloatingButton();
}

export async function unload(): Promise<void> {
    console.log("Anki Sync 插件已卸载");
    const el = document.getElementById(NETWORK_IFRAME_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    networkLayerReady = false;
    networkLayerPromise = null;
    
    // 清理浮动按钮
    const floatingBtn = document.getElementById('orca-anki-sync-floating-btn');
    if (floatingBtn && floatingBtn.parentNode) {
        floatingBtn.parentNode.removeChild(floatingBtn);
    }
}

// ---------------------------------------------------------
// 网络层函数
// ---------------------------------------------------------
function initNetworkLayer(): Promise<void> {
    if (networkLayerReady) return Promise.resolve();
    if (networkLayerPromise) return networkLayerPromise;

    const existingIframe = document.getElementById(NETWORK_IFRAME_ID) as HTMLIFrameElement | null;
    if (existingIframe) {
        networkLayerReady = true;
        return Promise.resolve();
    }

    networkLayerPromise = new Promise<void>((resolve, reject) => {
        try {
            const iframe = document.createElement('iframe');
            iframe.id = NETWORK_IFRAME_ID;
            iframe.style.display = 'none';
            iframe.src = 'about:blank';
            iframe.onload = () => {
                networkLayerReady = true;
                console.log("[Network] Clean XHR Layer ready.");
                resolve(void 0);
            };
            iframe.onerror = (e: any) => {
                console.error("[Network] Iframe load failed", e);
                reject(new Error('网络层初始化失败'));
            };
            setTimeout(() => {
                if (!networkLayerReady) {
                    console.warn("[Network] Iframe timeout, using fallback");
                    networkLayerReady = true;
                    resolve(void 0);
                }
            }, 1000);
            document.body.appendChild(iframe);
        } catch (e: any) {
            console.error("Init network failed", e);
            reject(e);
        }
    });
    return networkLayerPromise;
}

function getCleanXHR(): XMLHttpRequest {
    try {
        const iframe = document.getElementById(NETWORK_IFRAME_ID) as HTMLIFrameElement | null;
        const win = iframe?.contentWindow as any;
        if (win && win.XMLHttpRequest && typeof win.XMLHttpRequest === 'function') {
            return new win.XMLHttpRequest();
        }
    } catch (e: any) {
        console.warn("[Network] Fallback to standard XHR", e);
    }
    return new XMLHttpRequest();
}

function deepCleanForAnki(obj: any): any {
    if (obj === null || obj === undefined) return '';
    if (typeof obj === 'string') return obj;
    if (typeof obj === 'number' || typeof obj === 'boolean') return obj;
    if (Array.isArray(obj)) {
        return obj.map(item => deepCleanForAnki(item)).filter(item => item !== '');
    }
    if (typeof obj === 'object') {
        const result: any = {};
        for (const key in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, key)) {
                const value = obj[key];
                if (key === 'fields' && typeof value === 'object') {
                    result[key] = {};
                    for (const fieldKey in value) {
                        const fieldValue = value[fieldKey];
                        result[key][fieldKey] = (fieldValue === undefined || fieldValue === null)
                            ? ''
                            : String(fieldValue);
                    }
                } else {
                    const cleaned = deepCleanForAnki(value);
                    if (cleaned !== '' || key === 'id') {
                        result[key] = cleaned;
                    }
                }
            }
        }
        return result;
    }
    return String(obj);
}

async function invokeAnki(action: string, params: any): Promise<any> {
    await initNetworkLayer();
    const safeParams = deepCleanForAnki(params);
    console.log(`[Anki API] ${action}`, JSON.stringify(safeParams).substring(0, 200));

    const bodyStr = JSON.stringify({
        action: String(action),
        version: 6,
        params: safeParams
    });

    return new Promise((resolve, reject) => {
        try {
            const xhr = getCleanXHR();
            xhr.open('POST', pluginConfig.ankiUrl, true);
            xhr.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');

            const timer = setInterval(() => {
                try {
                    if (xhr.readyState === 4) {
                        clearInterval(timer);
                        
                        if (xhr.status === 0) {
                            reject(new Error("Network Error - Check AnkiConnect"));
                            return;
                        }

                        if (xhr.status >= 200 && xhr.status < 300) {
                            try {
                                const res = JSON.parse(xhr.responseText);
                                if (res.error) {
                                    console.error(`[Anki API Error] ${action}:`, res.error);
                                    reject(new Error(`Anki API Error: ${res.error}`));
                                } else {
                                    console.log(`[Anki API Success] ${action}`);
                                    resolve(res.result);
                                }
                            } catch (e) {
                                reject(new Error("Invalid JSON response"));
                            }
                        } else {
                            reject(new Error(`HTTP Error: ${xhr.status}`));
                        }
                    }
                } catch (e: any) {
                    clearInterval(timer);
                    reject(new Error("Polling Error: " + e.message));
                }
            }, 50);

            xhr.send(bodyStr);

            setTimeout(() => {
                clearInterval(timer);
                if (xhr.readyState !== 4) {
                    reject(new Error("Request timeout"));
                }
            }, 10000);

        } catch (e: any) {
            reject(new Error(`XHR Failed: ${e.message}`));
        }
    });
}

async function syncDeletionsFromAnki(): Promise<{ deleted: number; errors: number }> {
    const result = { deleted: 0, errors: 0 };
    
    try {
        console.log("[Anki Sync] Querying notes with tag 'orca-note'...");
        const noteIds = await invokeAnki('findNotes', { query: 'tag:orca-note' }) as any[];
        
        if (!noteIds || noteIds.length === 0) {
            console.log("[Anki Sync] No notes to check for deletions");
            return result;
        }
        
        console.log(`[Anki Sync] Checking ${noteIds.length} notes for deletions...`);
        const notesInfo = await invokeAnki('notesInfo', { notes: noteIds }) as any[];

        for (const note of notesInfo) {
            if (!note || !note.tags) continue;
            
            const blockIdTag = note.tags.find((tag: string) => tag.startsWith('orca-bid-'));
            if (!blockIdTag) {
                console.warn(`[Anki Sync] Note ${note.noteId} missing block ID tag, skipping`);
                continue;
            }
            
            const blockId = blockIdTag.replace('orca-bid-', '');
            
            if (!(orca as any)?.state?.blocks || !(orca as any).state.blocks[blockId]) {
                try {
                    console.log(`[Anki Sync] Deleting note ${note.noteId} for block ${blockId}`);
                    await invokeAnki('deleteNotes', { notes: [note.noteId] });
                    result.deleted++;
                } catch (error: any) {
                    console.error(`[Anki Sync] Failed to delete note ${note.noteId}:`, error);
                    result.errors++;
                }
            }
        }
        
        console.log(`[Anki Sync] Deletion sync complete: ${result.deleted} deleted, ${result.errors} errors`);
        
    } catch (error: any) {
        console.error("[Anki Sync] Deletion sync failed:", error);
        result.errors++;
    }
    
    return result;
}

async function syncCurrentPage(): Promise<SyncStats> {
    const stats: SyncStats = { total: 0, created: 0, updated: 0, failed: 0, skipped: 0 };
    
    if (!(orca as any)?.state?.blocks) {
        throw new Error("无法读取当前页面数据，请确保您在编辑一个文档页面");
    }

    const rawBlocksMap = (orca as any).state.blocks;
    let allBlocks: Block[] = [];
    
    for (const key in rawBlocksMap) {
        const b = rawBlocksMap[key];
        if (b && typeof b === 'object') allBlocks.push(deepClone(b));
    }

    console.log(`[Anki] 当前页面共 ${allBlocks.length} 个块`);

    let globalDefaultDeck = pluginConfig.defaultDeck;
    for (const block of allBlocks) {
        if (!block) continue;
        const text = block.text ? String(block.text) : "";
        if (text) {
            const deckMatch = text.match(/#deck:([^\s]+)/);
            if (deckMatch) {
                globalDefaultDeck = deckMatch[1];
                break;
            }
        }
    }

    const cardBlocks = allBlocks.filter(b => {
        const t = b && b.text ? String(b.text) : "";
        return t.includes('#card');
    });
    
    stats.total = cardBlocks.length;
    
    if (stats.total === 0) {
        throw new Error(
            `📌 未发现带有 #card 标签的。\n` +
            `当前页面共 ${allBlocks.length} 个块。\n` +
            `💡 提示：此功能仅同步当前页面。如需同步其他页面，请打开对应页面后再次执行。`
        );
    }

    console.log(`[Anki] 找到 ${cardBlocks.length} 个抽认卡块，开始同步...`);

    for (const block of cardBlocks) {
        try {
            const result = await processCard(block, globalDefaultDeck, rawBlocksMap);
            if (result === 'created') stats.created++;
            else if (result === 'updated') stats.updated++;
            else stats.skipped++;
        } catch (error: any) {
            console.error(`[卡片错误] BlockID: ${block.id}`, error);
            stats.failed++;
        }
    }

    return stats;
}

function formatSyncMessage(stats: SyncStats): string {
    const total = stats.created + stats.updated + stats.failed + stats.skipped;
    
    if (stats.failed === 0 && stats.created === 0 && stats.updated === 0) {
        return `✅ 所有 ${total} 个卡片已是最新，无需同步`;
    }
    
    let msg = `📊 同步统计\n`;
    msg += `━━━━━━━━━━━━━━\n`;
    
    if (stats.created > 0) msg += `✨ 新增: ${stats.created} 个\n`;
    if (stats.updated > 0) msg +=  `🔄 更新: ${stats.updated} 个\n`;
    if (stats.failed > 0) msg += `❌ 失败: ${stats.failed} 个\n`;
    if (stats.skipped > 0) msg += `⏭️  跳过: ${stats.skipped} 个\n`;
    
    msg += `━━━━━━━━━━━━━━\n`;
    msg += `总计处理: ${total} 个卡片`;
    
    return msg;
}

function showSyncHistory(): void {
    if (syncHistory.length === 0) {
        notify("暂无同步记录", "info", {});
        return;
    }

    let historyText = `📋 最近 ${syncHistory.length} 次同步记录\n`;
    historyText += `═══════════════════════════════════\n\n`;

    for (const entry of syncHistory) {
        const time = new Date(entry.timestamp).toLocaleTimeString('zh-CN');
        const date = new Date(entry.timestamp).toLocaleDateString('zh-CN');
        const typeIcon = entry.type === 'sync' ? '🔄' : '🗑️';
        
        historyText += `${typeIcon} ${date} ${time} | 页面: ${entry.pageName}\n`;
        
        if (entry.type === 'sync') {
            const s = entry.stats;
            historyText += `   新增:${s.created} 更新:${s.updated} 失败:${s.failed}\n`;
        } else {
            const s = entry.stats;
            historyText += `   删除:${s.total} 失败:${s.failed}\n`;
        }
        
        historyText += '\n';
    }

    notify(historyText, "info", {
        duration: 15000,
        title: "同步历史",
        multiline: true
    });
}

function deepClone<T>(obj: T): T {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(item => deepClone(item)) as any;
    const result: any = {};
    for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            result[key] = deepClone((obj as any)[key]);
        }
    }
    return result;
}

function getGrandChildrenText(childrenBlocks: Block[], allBlocksMap: any): string {
    let parts: string[] = [];
    childrenBlocks.forEach(child => {
        if (child && child.children && Array.isArray(child.children)) {
            const grandChildren = child.children
                .map((id: string) => allBlocksMap[id])
                .filter((b: any) => b && b.text)
                .map((b: any) => deepClone(b));
            grandChildren.forEach((gc: any) => {
                if (gc.text) parts.push(String(gc.text));
            });
        }
    });
    return parts.join('<br>');
}

function getBlockProperty(safeBlock: Block, targetKey: string): string | null {
    if (!safeBlock) return null;
    const lowerKey = targetKey.toLowerCase();
    
    if (safeBlock.refs && Array.isArray(safeBlock.refs)) {
        for (const ref of safeBlock.refs) {
            if (ref && ref.data && Array.isArray(ref.data)) {
                const targetItem = ref.data.find((item: any) =>
                    item && item.name && String(item.name).toLowerCase() === lowerKey
                );
                if (targetItem) return extractValue(targetItem.value);
            }
        }
    }
    
    if (safeBlock.properties && Array.isArray(safeBlock.properties)) {
        const directProp = safeBlock.properties.find((p: any) =>
            p && p.name && String(p.name).toLowerCase() === lowerKey
        );
        if (directProp) return extractValue(directProp.value);
    }
    
    return null;
}

function extractValue(val: any): string {
    if (typeof val === 'string') return val;
    if (Array.isArray(val) && val.length > 0) return String(val[0]);
    if (val && typeof val === 'object' && val.value) return String(val.value);
    return String(val);
}

function isTaskBlock(block: Block): boolean {
    if (!block.properties || !Array.isArray(block.properties)) return false;
    
    const reprProp = block.properties.find((p: any) =>
        p && p.name === '_repr' && p.value && typeof p.value === 'object'
    );
    
    return reprProp && (reprProp.value.type === 'task' || reprProp.value.type === 'checkbox');
}

function isTaskChecked(block: Block): boolean {
    if (!block.properties || !Array.isArray(block.properties)) return false;
    
    const reprProp = block.properties.find((p: any) =>
        p && p.name === '_repr' && p.value && typeof p.value === 'object'
    );
    
    return reprProp && reprProp.value.state === 1;
}

async function processCard(block: Block, globalDefaultDeck: string, allBlocksMap: any): Promise<string> {
    const safeBlock = deepClone(block);
    const rawText = safeBlock.text ? (" " + safeBlock.text).trim() : "";
    
    let finalDeckName = globalDefaultDeck;
    const propDeck = getBlockProperty(safeBlock, 'deck');
    if (propDeck) finalDeckName = propDeck;
    else {
        const localDeckMatch = rawText.match(/#deck:([^\s]+)/);
        if (localDeckMatch) finalDeckName = localDeckMatch[1];
    }
    finalDeckName = String(finalDeckName);

    const cleanContent = rawText
        .replace(/#card/g, '')
        .replace(/#deck:[^\s]+/, '')
        .trim();

    let noteType = 'Basic';
    // 直接使用内联类型定义代替 NoteFields 接口
    let fields: { [key: string]: string } = {};
    const tags = ['orca-note', `orca-bid-${safeBlock.id}`];

    let children: Block[] = [];
    if (safeBlock.children && Array.isArray(safeBlock.children)) {
        children = safeBlock.children
            .map((id: string) => allBlocksMap[id])
            .filter((b: any) => b)
            .map((b: any) => deepClone(b));
    }

    const explanationText = getGrandChildrenText(children, allBlocksMap);

    const isChoiceQuestion = children.length > 0 && children.some(child => isTaskBlock(child));

    if (cleanContent.includes('{{c')) {
        noteType = 'Cloze';
        fields = {
            'Text': cleanContent,
            'Back Extra': explanationText
        };
    } else if (isChoiceQuestion) {
        noteType = '选择题';
        
        const optionTexts: string[] = [];
        const correctAnswers: string[] = [];
        
        children.forEach((child, index) => {
            const text = child.text ? String(child.text).trim() : "";
            optionTexts.push(text);
            
            if (isTaskChecked(child)) {
                correctAnswers.push((index + 1).toString());
            }
        });
        
        fields = {
            'id': String(safeBlock.id).substring(0, 8),
            'question': cleanContent,
            'options': optionTexts.join('||'),
            'answer': correctAnswers.join('||'),
            'notes': explanationText
        };
    } else {
        noteType = 'Basic';
        let front = cleanContent;
        let back = "";

        if (children.length > 0) {
            back = children.map((c: Block) => c.text ? (" " + c.text).trim() : "").join('<br>');
        } else {
            const parts = cleanContent.split('::');
            if (parts.length > 1) {
                front = parts[0].trim();
                back = parts.slice(1).join('<br>').trim();
            }
        }

        fields = {
            'Front': front,
            'Back': back,
            'Explanation': explanationText
        };
    }

    for (const key in fields) {
        const value = fields[key];
        fields[key] = (value === undefined || value === null) ? '' : String(value);
    }

    const logTitle = fields['question'] || fields['Front'] || fields['Text'] || "卡片";
    console.log(`[处理卡片] [${finalDeckName}] [${noteType}] ${String(logTitle).substring(0, 30)}...`);

    const notePayload = {
        deckName: finalDeckName,
        modelName: noteType,
        fields: fields,
        tags: tags
    };

    return await addOrUpdateAnkiNote(notePayload);
}

async function addOrUpdateAnkiNote(note: any): Promise<string> {
    const deckName = String(note.deckName);
    const noteType = String(note.modelName);
    
    let keyField = '';
    let keyValue = '';
    
    if (noteType === 'Cloze') {
        keyField = 'Text';
        keyValue = note.fields['Text'] || "";
    } else if (noteType === '选择题') {
        keyField = 'question';
        keyValue = note.fields['question'] || "";
    } else {
        keyField = 'Front';
        keyValue = note.fields['Front'] || "";
    }

    if (!keyValue) return 'skipped';

    const safeDeck = deckName.replace(/"/g, '\\"');
    const searchContent = keyValue.replace(/\n/g, ' ').replace(/\r/g, '').replace(/"/g, '\\"');
    const query = `deck:"${safeDeck}" "${keyField}:${searchContent}"`;

    try {
        const searchResult = await invokeAnki('findNotes', { query: query }) as any[];
        
        if (searchResult && searchResult.length > 0) {
            const noteId = searchResult[0];
            
            await invokeAnki('updateNoteFields', {
                note: { id: noteId, fields: note.fields }
            });
            
            if (note.tags && note.tags.length > 0) {
                await invokeAnki('addTags', {
                    notes: [Number(noteId)],
                    tags: note.tags.join(' ')
                });
            }
            
            return 'updated';
        } else {
            await invokeAnki('addNote', {
                note: {
                    deckName: deckName,
                    modelName: noteType,
                    fields: note.fields,
                    options: { allowDuplicate: false, duplicateScope: "deck" },
                    tags: note.tags
                }
            });
            return 'created';
        }
    } catch (e: any) {
        const errMsg = String(e.message || e);
        if (errMsg.includes('deck was not found')) {
            console.log(`创建缺失的牌组: ${deckName}`);
            await invokeAnki('createDeck', { deck: deckName });
            return await addOrUpdateAnkiNote(note);
        }
        if (errMsg.includes('field')) {
            throw new Error(`Anki模板字段缺失: ${errMsg}`);
        }
        throw e;
    }
}

// ---------------------------------------------------------
// 可拖动浮动按钮实现
// ---------------------------------------------------------
function injectFloatingButton(): void {
    const existingBtn = document.getElementById('orca-anki-sync-floating-btn');
    if (existingBtn) {
        console.log("[Floating Button] 按钮已存在，跳过创建");
        return;
    }

    const button = document.createElement('div');
    button.id = 'orca-anki-sync-floating-btn';
    button.innerHTML = '📚';
    button.title = 'Anki同步菜单 (可拖动)';
    
    // 加载保存的位置或使用默认位置
    const savedPosition = loadButtonPosition();
    const defaultRight = '30px';
    const defaultBottom = '30px';
    
    // 优化样式 - 更美观的浮动按钮
    button.style.cssText = `
        position: fixed;
        right: ${savedPosition ? `${savedPosition.x}px` : defaultRight};
        bottom: ${savedPosition ? `${savedPosition.y}px` : defaultBottom};
        width: 60px;
        height: 60px;
        background: linear-gradient(135deg, #3b82f6, #6366f1);
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 26px;
        cursor: grab;
        box-shadow: 0 4px 20px rgba(59, 130, 246, 0.3);
        z-index: 9999;
        transition: all 0.3s ease;
        color: white;
        user-select: none;
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        border: 1px solid rgba(255, 255, 255, 0.2);
    `;
    
    // 悬停效果
    button.onmouseover = () => {
        if (!isDragging) {
            button.style.transform = 'scale(1.1) translateY(-5px)';
            button.style.boxShadow = '0 6px 25px rgba(59, 130, 246, 0.4)';
        }
    };
    
    button.onmouseout = () => {
        if (!isDragging) {
            button.style.transform = 'scale(1) translateY(0)';
            button.style.boxShadow = '0 4px 20px rgba(59, 130, 246, 0.3)';
        }
    };
    
    // 拖拽功能实现
    let isMouseDown = false;
    let hasMoved = false;
    
    button.addEventListener('mousedown', (e: MouseEvent) => {
        isMouseDown = true;
        hasMoved = false;
        isDragging = false;
        
        dragStartPos = { x: e.clientX, y: e.clientY };
        const rect = button.getBoundingClientRect();
        buttonStartPos = { x: rect.left, y: rect.top };
        
        button.style.cursor = 'grabbing';
        button.style.transition = 'none';
        button.style.opacity = '0.8';
        
        e.preventDefault();
    });
    
    const handleMouseMove = (e: MouseEvent) => {
        if (!isMouseDown) return;
        
        const deltaX = e.clientX - dragStartPos.x;
        const deltaY = e.clientY - dragStartPos.y;
        
        // 判断是否真正移动（防止点击抖动）
        if (Math.abs(deltaX) > 5 || Math.abs(deltaY) > 5) {
            hasMoved = true;
            isDragging = true;
        }
        
        if (isDragging) {
            const newX = buttonStartPos.x + deltaX;
            const newY = buttonStartPos.y + deltaY;
            
            // 限制在视口内
            const maxX = window.innerWidth - button.offsetWidth;
            const maxY = window.innerHeight - button.offsetHeight;
            
            const clampedX = Math.max(0, Math.min(newX, maxX));
            const clampedY = Math.max(0, Math.min(newY, maxY));
            
            button.style.left = `${clampedX}px`;
            button.style.top = `${clampedY}px`;
            button.style.right = 'auto';
            button.style.bottom = 'auto';
        }
    };
    
    const handleMouseUp = () => {
        if (!isMouseDown) return;
        
        isMouseDown = false;
        button.style.cursor = 'grab';
        button.style.transition = 'all 0.3s ease';
        
        if (isDragging) {
            button.style.opacity = '1';
            
            // 保存最终位置（转换为 right/bottom 坐标）
            const rect = button.getBoundingClientRect();
            const position: ButtonPosition = {
                x: window.innerWidth - (rect.left + rect.width),
                y: window.innerHeight - (rect.top + rect.height)
            };
            saveButtonPosition(position);
            
            // 延迟重置拖拽状态，防止触发展开菜单
            setTimeout(() => {
                isDragging = false;
            }, 100);
        }
        
        isDragging = false;
    };
    
    // 全局监听鼠标移动和释放
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    
    // 点击事件（区分拖拽和点击）
    button.addEventListener('click', (e: MouseEvent) => {
        if (hasMoved || isDragging) {
            console.log("[Floating Button] 拖拽操作，不显示菜单");
            return;
        }
        
        console.log("[Floating Button] 按钮被点击，显示菜单");
        e.stopPropagation();
        e.preventDefault();
        showAnkiSyncMenu(e);
    });
    
    // 右键同样显示菜单
    button.addEventListener('contextmenu', (e: MouseEvent) => {
        e.preventDefault();
        showAnkiSyncMenu(e);
    });
    
    document.body.appendChild(button);
    console.log("[Floating Button] ✅ 可拖动浮动按钮创建成功");
}

// ---------------------------------------------------------
// 二级菜单实现
// ---------------------------------------------------------
function showAnkiSyncMenu(anchorEvent: MouseEvent): void {
    console.log("[Menu] 显示Anki同步菜单");
    
    const menuItems = [
        { id: 'sync-page', label: '🔄 同步当前页面', description: '将标记为#card的块同步到Anki', action: syncCurrentPageCommand },
        { id: 'sync-deletions', label: '🗑️ 同步删除', description: '删除Anki中已不存在的卡片', action: syncDeletionsCommand },
        { type: 'separator' },
        { id: 'view-history', label: '📋 查看同步历史', action: () => showSyncHistory() },
        { id: 'view-notifications', label: '🔔 通知历史', action: () => showNotificationHistory() },
        { type: 'separator' },
        { id: 'show-config', label: '⚙️ 查看配置', action: () => showConfig() },
        { id: 'set-config', label: '✏️ 修改配置', action: setConfigCommand }
    ];
    
    if ((orca as any).ui?.showContextMenu) {
        (orca as any).ui.showContextMenu(menuItems, {
            x: anchorEvent.clientX,
            y: anchorEvent.clientY,
            anchorElement: anchorEvent.target
        });
        return;
    }

    createCustomDropdownMenu(menuItems, anchorEvent);
}

function createCustomDropdownMenu(items: any[], anchorEvent: MouseEvent): void {
    const existing = document.getElementById('orca-anki-sync-dropdown');
    if (existing) existing.remove();

    const menu = document.createElement('div');
    menu.id = 'orca-anki-sync-dropdown';
    menu.style.cssText = `
        position: fixed;
        background: white;
        border: 1px solid #e0e0e0;
        border-radius: 8px;
        box-shadow: 0 4px 20px rgba(0,0,0,0.15);
        z-index: 10000;
        min-width: 220px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
    `;

    const rect = (anchorEvent.target as HTMLElement).getBoundingClientRect();
    const isFloatingBtn = (anchorEvent.target as HTMLElement).id === 'orca-anki-sync-floating-btn';
    
    if (isFloatingBtn) {
        // 从按钮位置弹出菜单
        const menuWidth = 220;
        const estimatedMenuHeight = items.length * 42;
        menu.style.right = `${window.innerWidth - rect.left + 10}px`;
        const topPosition = rect.top + rect.height / 2 - estimatedMenuHeight / 2;
        menu.style.top = `${Math.max(10, topPosition)}px`;
    } else {
        menu.style.top = `${rect.bottom + 5}px`;
        menu.style.left = `${rect.left}px`;
    }

    items.forEach(item => {
        if (item.type === 'separator') {
            const sep = document.createElement('div');
            sep.style.cssText = 'height: 1px; background: #eee; margin: 4px 0;';
            menu.appendChild(sep);
            return;
        }

        const menuItem = document.createElement('div');
        menuItem.style.cssText = `
            padding: 10px 16px;
            cursor: pointer;
            font-size: 14px;
            color: #333;
            transition: background 0.15s;
            border-radius: 4px;
            margin: 2px 4px;
        `;
        menuItem.innerHTML = `
            <span style="font-weight: 500;">${item.label}</span>
            ${item.description ? `<div style="font-size: 12px; color: #666; margin-top: 3px;">${item.description}</div>` : ''}
        `;

        menuItem.onmouseover = () => {
            menuItem.style.background = '#f0f7ff';
            menuItem.style.color = '#3b82f6';
        };
        menuItem.onmouseout = () => {
            menuItem.style.background = 'transparent';
            menuItem.style.color = '#333';
        };
        menuItem.onclick = () => {
            menu.remove();
            item.action();
        };

        menu.appendChild(menuItem);
    });

    document.body.appendChild(menu);

    const closeMenu = (e: MouseEvent) => {
        if (!menu.contains(e.target as Node)) {
            menu.remove();
            document.removeEventListener('click', closeMenu);
        }
    };
    setTimeout(() => document.addEventListener('click', closeMenu), 100);
}

// 导出
export {};