// 標準使用規範（與前端「標準（建議）」範本一致）
const STD_TERMS = (purpose) => [['使用目的', purpose, 'odrl:purpose'], ['保留期限', '取得後 180 天內刪除', 'ids:DELETE_AFTER'], ['取用頻率', '不限', 'odrl:count'], ['再散布', '不得轉提供第三方', 'odrl:distribute'],
  ['處理地點', '不限', 'odrl:spatial'], ['個資與去識別', '資料不含個資', 'odrl:anonymize'], ['標示出處', '對外呈現時須標示資料來源', 'odrl:attribute'], ['使用紀錄', '每次傳輸紀錄回報中介層', 'ids:LOG'],
  ['AI 推論／RAG 輸入', '允許', 'ai:ai-augment'], ['AI 模型訓練（含微調）', '須事先書面同意', 'ai:ai-training'], ['生成式 AI 訓練', '禁止', 'ai:ai-train-gen'],
  ['AI Agent 自動取用', '允許，但 Agent 須持本組織授權並標示 Agent 身分', 'odrl:assignee'], ['AI 產出物', '可對外提供，但不得還原或重現原始資料', 'odrl:derive']];
module.exports = { STD_TERMS };
