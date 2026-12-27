import styles from './image-styles.json' with {type:'json'};
export function imageStyleById(id){return styles.find(x=>x.id===id);}
export function applyImageStyle(prompt,id){if(!id)return prompt;const entry=imageStyleById(id);if(!entry)throw Error('所选图片风格不存在，请重新选择');const {instruction,...details}=entry.style;return `【画面风格：${entry.name}】\n按以下视觉风格处理。若有参考图，尽量保留参考图的主体、构图和用户要求；若无参考图，依据用户描述创作。\n${JSON.stringify(details,null,2)}\n\n【用户创作要求】\n${prompt||''}`;}
