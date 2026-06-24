#!/bin/bash
# Claude Code 模型切换脚本
# 用法: switch-claude <provider> [model]                     → 全局切换
#       switch-claude <provider> [model] --local [目录]      → 项目级切换（默认当前目录）
#       switch-claude status [目录]                          → 查看配置（默认当前目录）
#
# 支持六个平台:
#   deepseek  — DeepSeek 官方（Anthropic 协议直连）
#   glm       — GLM 官方（Anthropic 协议直连，z.ai）
#   mimo      — 小米 MiMo（Anthropic 协议直连，Token Plan）
#   xirang    — 星辰平台（OpenAI 协议，需本地代理转换）
#   siyou     — 私有 Qwen3-Coder（Anthropic 协议直连，New API）
#   dev       — 省钱高性能配置（Anthropic 协议直连，New API 多模型混合）
#   local     — 本地 235B 省钱（Anthropic 协议直连，New API 混合）
#
# 配置文件路径默认 ~/.claude/settings.json，可通过环境变量 CLAUDE_SETTINGS 修改

SETTINGS="${CLAUDE_SETTINGS:-$HOME/.claude/settings.json}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# ── 加载外部配置（覆盖脚本默认值）────────────────────
CONF_FILE="${SWITCH_CLAUDE_CONF:-$SCRIPT_DIR/switch-claude.conf}"
if [[ -f "$CONF_FILE" ]]; then
    source "$CONF_FILE"
fi

# ── 参数解析 ──────────────────────────────────────────
LOCAL=false
LOCAL_DIR=""
ARGS=()
prev_arg=""
for arg in "$@"; do
    case "$prev_arg" in
        --local|-l)
            LOCAL_DIR="${arg}"
            prev_arg=""
            continue
            ;;
    esac
    case "$arg" in
        --local|-l)
            LOCAL=true
            prev_arg="$arg"
            ;;
        *) ARGS+=("$arg") ;;
    esac
done
if $LOCAL && [[ -z "$LOCAL_DIR" ]]; then
    LOCAL_DIR="$PWD"
fi
if $LOCAL && [[ ! -d "$LOCAL_DIR" ]]; then
    echo "错误: 目录不存在: $LOCAL_DIR"
    exit 1
fi

PROVIDER="${ARGS[0]:-}"
MODEL="${ARGS[1]:-}"

# ── 通用 env 配置块（仅写到用户级，项目级不重复）─────
COMMON_ENV='
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
    "DISABLE_NON_ESSENTIAL_MODEL_CALLS": "1",
    "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS": "1",
    "CLAUDE_CODE_MAX_OUTPUT_TOKENS": "32768",
    "MAX_MCP_OUTPUT_TOKENS": "32768",
    "MAX_THINKING_TOKENS": "32768",
    "BASH_MAX_OUTPUT_LENGTH": "32768",
    "API_TIMEOUT_MS": "600000",
    "CLAUDE_AUTOCOMPACT_PCT_OVERRIDE": "80",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "1000000",
    "ENABLE_TOOL_SEARCH": "auto:5"'

# ── 用法 ──────────────────────────────────────────────
show_usage() {
    echo "Usage: switch-claude <provider> [model] [--local [目录]]"
    echo "       switch-claude status [目录]"
    echo ""
    echo "Providers:"
    echo "  deepseek    DeepSeek 官方（Anthropic 协议）"
    echo "  glm         GLM-5 官方（Anthropic 协议，z.ai）"
    echo "  mimo        小米 MiMo（Anthropic 协议，Token Plan）"
    echo "  xirang      星辰平台（OpenAI 协议，支持多模型）"
    echo "  siyou/sy    私有部署（Anthropic 协议，New API）"
    echo "  dev         省钱高性能（Anthropic 协议，New API 多模型混合）"
    echo "  local/235b  本地 235B 省钱（Anthropic 协议，New API 混合）"
    echo ""
    echo "Models (for mimo):"
    echo "  mimo-v2.5-pro      MiMo 旗舰推理模型，1M上下文（默认）"
    echo "  mimo-v2.5          MiMo 原生多模态，1M上下文"
    echo "  mimo-v2-pro        MiMo 旗舰推理模型，1M上下文"
    echo "  mimo-v2-omni       MiMo 全模态模型，128K上下文"
    echo "  mimo-v2-flash      MiMo 快速模型，128K上下文"
    echo "                     （1M模型自动加[1m]后缀，如 mimo-v2.5-pro[1m]）"
    echo ""
    echo "Models (for xirang only):"
    echo "  glm-5.1           智谱 GLM-5.1（默认）"
    echo "  glm-5-turbo       智谱 GLM-5 Turbo"
    echo "  deepseek-v4-pro   DeepSeek V4 Pro"
    echo "  deepseek-v4-flash DeepSeek V4 Flash"
    echo ""
    echo "Models (for dev):"
    echo "  mimo-v2.5-pro    MiMo 旗舰推理（默认：Sonnet，1M上下文）"
    echo "  deepseek-v4-pro  DeepSeek V4 Pro 1M上下文（可选：Sonnet）"
    echo "  deepseek-v4-flash DeepSeek V4 Flash 1M上下文（可选：Sonnet）"
    echo "                     Plan固定glm-5.1 | Haiku固定mimo-v2.5-pro | Sub固定qwen3-vl-235b"
    echo ""
    echo "Models (for local):"
    echo "  (无需指定模型，四档固定：Opus=glm-5.1 | Sonnet/Haiku/Sub=qwen3-235b)"
    echo "                     Plan固定glm-5.1（云上付费，低频）| 余下三档本地免费"
    echo ""
    echo "Models (for siyou):"
    echo "  coder            Qwen3-Coder-Next 80B MoE（默认）"
    echo "  vision           Qwen2.5-VL-72B 视觉模型"
    echo ""
    echo "Options:"
    echo "  --local [目录]  仅对指定项目目录生效，默认为当前目录"
    echo "                  写入 <目录>/.claude/settings.json"
    echo ""
    echo "Examples:"
    echo "  switch-claude deepseek                           # 全局切 DeepSeek"
    echo "  switch-claude mimo                               # 全局切 MiMo（默认 mimo-v2.5-pro）"
    echo "  switch-claude mimo mimo-v2-flash                 # 全局切 MiMo 快速模型"
    echo "  switch-claude xirang glm-5.1                     # 全局切星辰/GLM-5.1"
    echo "  switch-claude xirang deepseek-v4-pro --local     # 当前项目用 DS Pro"
    echo "  switch-claude xirang glm-5.1 --local /path/proj  # 指定项目用 GLM-5.1"
    echo "  switch-claude conf                               # 生成配置模板"
    echo "  switch-claude dev glm-5.1                        # 全局切省钱配置(主力GLM/DS混合)"
    echo "  switch-claude local                              # 全局切本地235B省钱(执行235b,规划glm)"
    echo "  switch-claude status                             # 查看当前目录配置"
    echo "  switch-claude status /path/to/project            # 查看指定目录配置"
    echo ""
    echo "Environment variables (for xirang):"
    echo "  XIRANG_BASE_URL   星辰平台 API 地址"
    echo "  XIRANG_TOKEN      星辰平台 API Token"
    echo "  XIRANG_LISTEN     代理监听地址（默认 127.0.0.1:18900）"
}

# ── status: 查看配置 ──────────────────────────────────
show_status() {
    local STATUS_DIR="${1:-$PWD}"
    if [[ ! -d "$STATUS_DIR" ]]; then
        echo "错误: 目录不存在: $STATUS_DIR"
        exit 1
    fi

    echo "=== Claude Code 模型配置 ==="
    echo "查看目录: $STATUS_DIR"
    echo ""

    _print_settings() {
        local filepath="$1"
        local label="$2"
        local extra="$3"
        python3 -c "
import json, sys
filepath = sys.argv[1]
label = sys.argv[2]
extra = sys.argv[3]
with open(filepath) as f:
    d = json.load(f)
env = d.get('env', {})
model = d.get('model', '(未设置)')
if env or model != '(未设置)':
    print(f'  model 显示名: {model}')
    keys = ['ANTHROPIC_BASE_URL','ANTHROPIC_MODEL',
            'CLAUDE_CODE_SUBAGENT_MODEL','ANTHROPIC_DEFAULT_OPUS_MODEL',
            'ANTHROPIC_DEFAULT_SONNET_MODEL','ANTHROPIC_DEFAULT_HAIKU_MODEL']
    for k in keys:
        if k in env:
            print(f'  {k} = {env[k]}{extra}')
else:
    print('  (无模型相关配置)')
" "$filepath" "$label" "$extra"
    }

    if [[ -f "$SETTINGS" ]]; then
        echo "--- 用户级默认 ($SETTINGS) ---"
        _print_settings "$SETTINGS" "用户级" ""
    else
        echo "用户级配置: 不存在"
    fi

    local PROJ_SETTINGS="$STATUS_DIR/.claude/settings.json"
    echo ""
    if [[ -f "$PROJ_SETTINGS" ]]; then
        echo "--- 项目级 ($PROJ_SETTINGS) ---"
        _print_settings "$PROJ_SETTINGS" "项目级" "  ← 覆盖用户级"
    else
        echo "项目级配置: 不存在（使用用户级默认）"
    fi

    local LOCAL_SETTINGS="$STATUS_DIR/.claude/settings.local.json"
    if [[ -f "$LOCAL_SETTINGS" ]]; then
        echo ""
        echo "--- 本地覆盖 ($LOCAL_SETTINGS) ---"
        python3 -c "
import json, sys
with open(sys.argv[1]) as f:
    d = json.load(f)
env = d.get('env', {})
model = d.get('model', '')
if env or model:
    if model: print(f'  model 显示名: {model}')
    for k,v in env.items():
        if k.startswith('ANTHROPIC') or k.startswith('CLAUDE_CODE_SUBAGENT'):
            print(f'  {k} = {v}  ← 最高优先级')
else:
    print('  (无模型相关配置)')
" "$LOCAL_SETTINGS"
    fi
}

# ── 辅助函数：写配置 ──────────────────────────────────
write_config() {
    local label="$1" model_env="$2" managed="$3" ccm_prov="$4"
    # 第5个参数：自定义通用 env 块（非空则替代 COMMON_ENV）
    local common_env="${5:-$COMMON_ENV}"

    if $LOCAL; then
        local target="$LOCAL_DIR/.claude/settings.json"
        mkdir -p "$(dirname "$target")"
        echo "写入项目配置: $target"
        python3 -c "
import json, os, sys
target = sys.argv[1]
model_display = sys.argv[2]
fast = sys.argv[3]
d = {}
if os.path.exists(target):
    with open(target) as f:
        d = json.load(f)
d['env'] = {$model_env}
d['model'] = model_display
d['language'] = 'zh-CN'
with open(target, 'w') as f:
    json.dump(d, f, indent=2, ensure_ascii=False)
print(f'  主模型: {model_display}')
print(f'  Fast/Sub: {fast}')
" "$target" "$MODEL_DISPLAY" "${FAST:-$MODEL_DISPLAY}"
    else
        if [[ ! -f "$SETTINGS" ]]; then
            mkdir -p "$(dirname "$SETTINGS")"
            echo '{}' > "$SETTINGS"
        fi
        python3 -c "
import json, sys
settings_path = sys.argv[1]
model_display = sys.argv[2]
managed = sys.argv[3]
ccm_prov = sys.argv[4]
with open(settings_path, 'r') as f:
    d = json.load(f)
d['env'] = {$model_env$common_env}
d['model'] = model_display
d['language'] = 'zh-CN'
d['statusLine'] = {'type': 'command', 'command': 'python3 ~/.claude/statusline.py'}
d['ccmManaged'] = managed == 'True'
d['ccmProvider'] = ccm_prov
with open(settings_path, 'w') as f:
    json.dump(d, f, indent=2, ensure_ascii=False)
" "$SETTINGS" "$MODEL_DISPLAY" "$managed" "$ccm_prov"
    fi
}

# ── 入口检查 ──────────────────────────────────────────
if [[ "${ARGS[0]:-}" == "status" ]]; then
    show_status "${ARGS[1]:-}"
    exit 0
fi

if [[ -z "$PROVIDER" ]]; then
    show_usage
    exit 1
fi

# ── 分发 ──────────────────────────────────────────────
case "$PROVIDER" in
    deepseek|ds)
        MODEL_DISPLAY="opusplan"
        FAST="deepseek-v4-flash[1m]"
        echo "Switching to DeepSeek V4 Pro / opusplan (Anthropic 协议, 1M上下文)..."
        if $LOCAL; then echo "  [项目级模式 → $LOCAL_DIR]"; fi
        DS_BASE="${DS_BASE_URL:-https://api.deepseek.com/anthropic}"
        DS_KEY="${DS_AUTH_TOKEN:-sk-65f82ad4894e4cbc96b9c150e769bff9}"
        MODEL_ENV='
            "ANTHROPIC_BASE_URL": "'$DS_BASE'",
            "ANTHROPIC_AUTH_TOKEN": "'$DS_KEY'",
            "ANTHROPIC_MODEL": "opusplan",
            "ANTHROPIC_DEFAULT_OPUS_MODEL": "deepseek-v4-pro[1m]",
            "ANTHROPIC_DEFAULT_SONNET_MODEL": "deepseek-v4-pro[1m]",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL": "deepseek-v4-flash[1m]",
            "CLAUDE_CODE_SUBAGENT_MODEL": "deepseek-v4-flash[1m]",'
        write_config "DeepSeek" "$MODEL_ENV" "True" "deepseek"
        echo "Switched to DeepSeek V4 Pro (opusplan)"
        ;;

    glm)
        MODEL_DISPLAY="opusplan"
        FAST="glm-5-turbo"
        echo "Switching to GLM-5.1 / opusplan (Anthropic 协议)..."
        if $LOCAL; then echo "  [项目级模式 → $LOCAL_DIR]"; fi
        GLM_BASE="${GLM_BASE_URL:-https://open.bigmodel.cn/api/anthropic}"
        GLM_KEY="${GLM_AUTH_TOKEN:-65ef71833075475cb913deefd49cb052.eCOMnk8PA6n1Cvm4}"
        MODEL_ENV='
            "ANTHROPIC_BASE_URL": "'$GLM_BASE'",
            "ANTHROPIC_AUTH_TOKEN": "'$GLM_KEY'",
            "ANTHROPIC_MODEL": "opusplan",
            "ANTHROPIC_DEFAULT_OPUS_MODEL": "glm-5.1",
            "ANTHROPIC_DEFAULT_SONNET_MODEL": "glm-5.1",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL": "glm-4.5-air",
            "CLAUDE_CODE_SUBAGENT_MODEL": "glm-5-turbo",'
        write_config "GLM" "$MODEL_ENV" "True" "glm"
        echo "Switched to GLM-5.1 (opusplan)"
        echo "  Opus/Sonnet: glm-5.1 | Haiku: glm-4.5-air | Sub: glm-5-turbo"
        ;;

    mimo|mi)
        # 小米 MiMo — Anthropic 协议直连（Token Plan）
        if [[ -z "$MODEL" ]]; then
            PRIMARY="mimo-v2.5-pro"
        else
            PRIMARY="$MODEL"
        fi
        case "$PRIMARY" in
            mimo-v2.5-pro)  FAST="mimo-v2-flash"; MODEL_ID="mimo-v2.5-pro[1m]" ;;
            mimo-v2.5)      FAST="mimo-v2-flash"; MODEL_ID="mimo-v2.5[1m]" ;;
            mimo-v2-pro)    FAST="mimo-v2-flash"; MODEL_ID="mimo-v2-pro[1m]" ;;
            mimo-v2-omni)   FAST="mimo-v2-flash"; MODEL_ID="mimo-v2-omni" ;;
            mimo-v2-flash)  FAST="mimo-v2-flash"; MODEL_ID="mimo-v2-flash" ;;
            *)              FAST="mimo-v2-flash"; MODEL_ID="$PRIMARY" ;;
        esac
        MODEL_DISPLAY="opusplan"

        echo "Switching to 小米 MiMo / $MODEL_ID / opusplan (Anthropic 协议, Token Plan)..."
        if $LOCAL; then echo "  [项目级模式 → $LOCAL_DIR]"; fi
        MIMO_BASE="${MIMO_BASE_URL:-https://token-plan-sgp.xiaomimimo.com/anthropic}"
        MIMO_KEY="${MIMO_AUTH_TOKEN:-tp-s9r8rymqawx5xj8q6s7s2eyq4mow69yli3ytumoi2k6au61t}"
        MODEL_ENV='
            "ANTHROPIC_BASE_URL": "'$MIMO_BASE'",
            "ANTHROPIC_AUTH_TOKEN": "'$MIMO_KEY'",
            "ANTHROPIC_MODEL": "opusplan",
            "ANTHROPIC_DEFAULT_OPUS_MODEL": "'$MODEL_ID'",
            "ANTHROPIC_DEFAULT_SONNET_MODEL": "'$MODEL_ID'",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL": "'$FAST'",
            "CLAUDE_CODE_SUBAGENT_MODEL": "'$FAST'",'
        write_config "小米MiMo" "$MODEL_ENV" "True" "mimo"
        echo "Switched to 小米 MiMo / $MODEL_ID (opusplan)"
        echo "  Opus/Sonnet: $MODEL_ID | Haiku/Sub: $FAST"
        ;;

    xirang|xr)
        # 星辰平台 — OpenAI 协议，通过本地代理实现 Anthropic→OpenAI 转换
        if [[ -z "$MODEL" ]]; then
            PRIMARY="glm-5.1"
            FAST="glm-5-turbo"
        else
            PRIMARY="$MODEL"
            case "$MODEL" in
                glm-5.1)           FAST="glm-5-turbo" ;;
                glm-5-turbo)       FAST="glm-5-turbo" ;;
                deepseek-v4-pro)   FAST="deepseek-v4-flash" ;;
                deepseek-v4-flash) FAST="deepseek-v4-flash" ;;
                *)                 FAST="$MODEL" ;;
            esac
        fi
        MODEL_DISPLAY="opusplan"

        # 读取环境变量或使用默认值
        XIRANG_TOKEN_VAL="${XIRANG_TOKEN:-06a739de3bbb95084968f4f2f156df96}"
        XIRANG_LISTEN_VAL="${XIRANG_LISTEN:-127.0.0.1:18900}"

        # 检查并启动协议转换代理（仅 xirang 需要）
        if ! pgrep -f "xirang-proxy.py" > /dev/null 2>&1; then
            echo "启动协议转换代理..."
            if [[ ! -f ~/.claude/xirang-proxy.py ]]; then
                cp "$SCRIPT_DIR/xirang-proxy.py" ~/.claude/xirang-proxy.py
            fi
            nohup python3 ~/.claude/xirang-proxy.py > /tmp/xirang-proxy.log 2>&1 &
            sleep 1
            if pgrep -f "xirang-proxy.py" > /dev/null 2>&1; then
                echo "代理已启动 (pid $(pgrep -f xirang-proxy.py | head -1))"
            else
                echo "代理启动失败，查看 /tmp/xirang-proxy.log"
                exit 1
            fi
        else
            echo "代理已在运行 (pid $(pgrep -f xirang-proxy.py | head -1))"
        fi

        # 从 XIRANG_LISTEN 提取主机和端口
        LISTEN_HOST="${XIRANG_LISTEN_VAL%%:*}"
        LISTEN_PORT="${XIRANG_LISTEN_VAL##*:}"
        BASE_URL="http://${LISTEN_HOST}:${LISTEN_PORT}"

        echo "Switching to 星辰平台 / $PRIMARY / opusplan (通过本地代理)..."
        if $LOCAL; then echo "  [项目级模式 → $LOCAL_DIR]"; fi
        MODEL_ENV="
            \"ANTHROPIC_BASE_URL\": \"$BASE_URL\",
            \"ANTHROPIC_AUTH_TOKEN\": \"$XIRANG_TOKEN_VAL\",
            \"ANTHROPIC_MODEL\": \"opusplan\",
            \"ANTHROPIC_DEFAULT_OPUS_MODEL\": \"$PRIMARY\",
            \"ANTHROPIC_DEFAULT_SONNET_MODEL\": \"$FAST\",
            \"ANTHROPIC_DEFAULT_HAIKU_MODEL\": \"$FAST\",
            \"CLAUDE_CODE_SUBAGENT_MODEL\": \"$FAST\",
            \"CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS\": \"1\","
        write_config "星辰" "$MODEL_ENV" "False" ""
        echo "Switched to 星辰平台 / $PRIMARY (opusplan)"
        echo "  Opus: $PRIMARY | Sonnet/Haiku/Sub: $FAST"
        echo "代理: $BASE_URL → xirang.sctel.com.cn"
        ;;

    siyou|sy)
        # 私有部署 — Anthropic 协议直连（New API）
        if [[ -z "$MODEL" || "$MODEL" == "coder" ]]; then
            PRIMARY="qwen3-coder-next"
        elif [[ "$MODEL" == "vision" ]]; then
            PRIMARY="qwen2.5-vl-72b"
        else
            PRIMARY="$MODEL"
        fi
        MODEL_DISPLAY="opusplan"

        echo "Switching to 私有部署 / $PRIMARY / opusplan (Anthropic 协议, New API)..."
        if $LOCAL; then echo "  [项目级模式 → $LOCAL_DIR]"; fi
        NEWAPI_BASE="${NEWAPI_BASE_URL:-http://125.122.33.48:3000}"
        NEWAPI_KEY="${NEWAPI_AUTH_TOKEN:-sk-6XenbmOuvayNRrGxVs1tK3iAgqPeDUW9YxyFmtutCTDjoSIa}"
        MODEL_ENV='
            "ANTHROPIC_BASE_URL": "'$NEWAPI_BASE'",
            "ANTHROPIC_AUTH_TOKEN": "'$NEWAPI_KEY'",
            "ANTHROPIC_MODEL": "opusplan",
            "ANTHROPIC_DEFAULT_OPUS_MODEL": "'$PRIMARY'",
            "ANTHROPIC_DEFAULT_SONNET_MODEL": "'$PRIMARY'",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL": "'$PRIMARY'",
            "CLAUDE_CODE_SUBAGENT_MODEL": "'$PRIMARY'",'
        # 私有部署 128K 上下文，降低 token 限制避免超限
        SIYOU_COMMON_ENV='
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
    "DISABLE_NON_ESSENTIAL_MODEL_CALLS": "1",
    "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS": "1",
    "CLAUDE_CODE_MAX_OUTPUT_TOKENS": "16384",
    "MAX_MCP_OUTPUT_TOKENS": "16384",
    "MAX_THINKING_TOKENS": "16384",
    "BASH_MAX_OUTPUT_LENGTH": "32768",
    "API_TIMEOUT_MS": "600000",
    "CLAUDE_AUTOCOMPACT_PCT_OVERRIDE": "80",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "1000000",
    "ENABLE_TOOL_SEARCH": "auto:5"'
        write_config "私有Qwen" "$MODEL_ENV" "False" "" "$SIYOU_COMMON_ENV"
        echo "Switched to 私有部署 / $PRIMARY"
        ;;

    dev)
        # 省钱高性能配置 — opusplan 混合模式（New API 多模型混合）
        # Plan: glm-5.1 深度推理 | Exec: mimo-v2.5-pro[1M] 主力推理
        # Haiku: mimo-v2.5-pro 快速 | Sub: qwen3-vl-235b 子代理
        OPUS_MODEL="glm-5.1"
        SONNET_MODEL="mimo-v2.5-pro[1M]"
        HAIKU_MODEL="mimo-v2.5-pro"
        SUB_MODEL="qwen3-vl-235b"

        DEV_COMMON_ENV='
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
    "DISABLE_NON_ESSENTIAL_MODEL_CALLS": "1",
    "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS": "1",
    "CLAUDE_CODE_MAX_OUTPUT_TOKENS": "32768",
    "MAX_MCP_OUTPUT_TOKENS": "32768",
    "MAX_THINKING_TOKENS": "32768",
    "BASH_MAX_OUTPUT_LENGTH": "32768",
    "API_TIMEOUT_MS": "600000",
    "CLAUDE_AUTOCOMPACT_PCT_OVERRIDE": "80",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "1000000",
    "ENABLE_TOOL_SEARCH": "true"'

        echo "Switching to Dev 省钱配置 / opusplan (New API 多模型混合)..."
        echo "  Opus: $OPUS_MODEL | Sonnet: $SONNET_MODEL | Haiku: $HAIKU_MODEL | Sub: $SUB_MODEL"
        if $LOCAL; then echo "  [项目级模式 → $LOCAL_DIR]"; fi
        NEWAPI_BASE="${NEWAPI_BASE_URL:-http://125.122.33.48:3000}"
        NEWAPI_KEY="${NEWAPI_AUTH_TOKEN:-sk-6XenbmOuvayNRrGxVs1tK3iAgqPeDUW9YxyFmtutCTDjoSIa}"
        MODEL_ENV='
            "ANTHROPIC_BASE_URL": "'$NEWAPI_BASE'",
            "ANTHROPIC_AUTH_TOKEN": "'$NEWAPI_KEY'",
            "ANTHROPIC_MODEL": "opusplan",
            "ANTHROPIC_DEFAULT_OPUS_MODEL": "'$OPUS_MODEL'",
            "ANTHROPIC_DEFAULT_OPUS_MODEL_NAME": "'$OPUS_MODEL'",
            "ANTHROPIC_DEFAULT_SONNET_MODEL": "'$SONNET_MODEL'",
            "ANTHROPIC_DEFAULT_SONNET_MODEL_NAME": "'$SONNET_MODEL'",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL": "'$HAIKU_MODEL'",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME": "'$HAIKU_MODEL'",
            "CLAUDE_CODE_SUBAGENT_MODEL": "'$SUB_MODEL'",'
        FAST="$HAIKU_MODEL"
        MODEL_DISPLAY="opusplan"
        write_config "Dev省钱" "$MODEL_ENV" "False" "" "$DEV_COMMON_ENV"
        echo "Switched to Dev 省钱配置 (opusplan)"
        ;;


    local|235b|lo)
        # 本地 235B 省钱配置 — opusplan 混合（New API 直连，Anthropic 协议）
        # Plan: glm-5.1 深度推理（云上付费，低频）| Exec: qwen3-235b 主力（本地免费）
        # Haiku: qwen3-235b（本地免费）| Sub: qwen3-235b（本地免费）
        # 4 卡只跑 GPTQ 版（端口8004），VL 版未运行，故 Sub 也用 qwen3-235b
        OPUS_MODEL="glm-5.1"
        SONNET_MODEL="qwen3-235b"
        HAIKU_MODEL="qwen3-235b"
        SUB_MODEL="qwen3-235b"

        # 235B 已 YaRN 外推到 80K，compact 窗口需匹配（云上 1M 的不能复用）
        LOCAL_COMMON_ENV='
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
    "DISABLE_NON_ESSENTIAL_MODEL_CALLS": "1",
    "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS": "1",
    "CLAUDE_CODE_MAX_OUTPUT_TOKENS": "8192",
    "MAX_MCP_OUTPUT_TOKENS": "16384",
    "MAX_THINKING_TOKENS": "8192",
    "BASH_MAX_OUTPUT_LENGTH": "32768",
    "API_TIMEOUT_MS": "600000",
    "CLAUDE_AUTOCOMPACT_PCT_OVERRIDE": "80",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "65000",
    "ENABLE_TOOL_SEARCH": "auto:5"'

        echo "Switching to 本地 235B 省钱配置 / opusplan (New API 混合)..."
        echo "  Opus: $OPUS_MODEL | Sonnet: $SONNET_MODEL | Haiku: $HAIKU_MODEL | Sub: $SUB_MODEL"
        if $LOCAL; then echo "  [项目级模式 → $LOCAL_DIR]"; fi
        NEWAPI_BASE="${NEWAPI_BASE_URL:-http://125.122.33.48:3000}"
        NEWAPI_KEY="${NEWAPI_AUTH_TOKEN:-sk-6XenbmOuvayNRrGxVs1tK3iAgqPeDUW9YxyFmtutCTDjoSIa}"
        MODEL_ENV='
            "ANTHROPIC_BASE_URL": "'$NEWAPI_BASE'",
            "ANTHROPIC_AUTH_TOKEN": "'$NEWAPI_KEY'",
            "ANTHROPIC_MODEL": "opusplan",
            "ANTHROPIC_DEFAULT_OPUS_MODEL": "'$OPUS_MODEL'",
            "ANTHROPIC_DEFAULT_OPUS_MODEL_NAME": "'$OPUS_MODEL'",
            "ANTHROPIC_DEFAULT_SONNET_MODEL": "'$SONNET_MODEL'",
            "ANTHROPIC_DEFAULT_SONNET_MODEL_NAME": "'$SONNET_MODEL'",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL": "'$HAIKU_MODEL'",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME": "'$HAIKU_MODEL'",
            "CLAUDE_CODE_SUBAGENT_MODEL": "'$SUB_MODEL'",'
        FAST="$HAIKU_MODEL"
        MODEL_DISPLAY="opusplan"
        write_config "本地235B" "$MODEL_ENV" "False" "" "$LOCAL_COMMON_ENV"
        echo "Switched to 本地 235B 省钱配置 (opusplan)"
        echo "  Sonnet/Haiku/Sub: qwen3-235b (本地免费) | Opus: glm-5.1"
        ;;

    *)
        echo "Unknown provider: $PROVIDER"
        show_usage
        exit 1
        ;;
esac
