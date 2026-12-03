function requiredText(value,label){if(typeof value!=="string"||!value.trim())throw new Error(`${label} must be nonempty text`);return value;}

function indexRecords(records,label){if(!Array.isArray(records)||records.length===0)throw new Error(`${label} must be a nonempty array`);const index=new Map();for(const record of records){if(!record||typeof record!=="object"||Array.isArray(record))throw new Error(`Invalid ${label} record`);const id=requiredText(record.id,`${label} ID`);if(index.has(id))throw new Error(`Duplicate ${label} ID: ${id}`);index.set(id,record);}return index;}

export function validateCorpus(corpus){if(!corpus||corpus.version!==1)throw new Error("Unsupported corpus version");requiredText(corpus.title,"Corpus title");const editions=indexRecords(corpus.editions,"edition"),passages=indexRecords(corpus.passages,"passage"),concepts=indexRecords(corpus.concepts,"concept");for(const e of editions.values()){for(const key of ["title","author","edition","language","source","kind","rightsNote"])requiredText(e[key],`Edition ${e.id}: ${key}`);if(!["redistributable","pending","restricted","unknown"].includes(e.rights))throw new Error(`Invalid rights status: ${e.id}`);}
for(const p of passages.values()){if(!editions.has(p.editionId))throw new Error(`Unknown edition: ${p.id}`);requiredText(p.locator,`Passage locator: ${p.id}`);requiredText(p.text,`Passage text: ${p.id}`);}
for(const c of concepts.values()){requiredText(c.label,`Concept label: ${c.id}`);if(!Array.isArray(c.aliases)||c.aliases.some(a=>typeof a!=="string"||!a.trim()))throw new Error(`Invalid aliases: ${c.id}`);}
if(!Array.isArray(corpus.relationships))throw new Error("Relationships must be an array");const ids=new Set();for(const r of corpus.relationships){if(!r||typeof r!=="object")throw new Error("Invalid relationship");requiredText(r.id,"Relationship ID");if(ids.has(r.id))throw new Error(`Duplicate relationship: ${r.id}`);ids.add(r.id);if(!concepts.has(r.from)||!concepts.has(r.to)||r.from===r.to)throw new Error(`Invalid relationship endpoints: ${r.id}`);requiredText(r.label,`Relationship label: ${r.id}`);if(!["reviewed","unreviewed"].includes(r.review))throw new Error(`Invalid review state: ${r.id}`);if(r.review==="reviewed")requiredText(r.reviewNote,`Review rationale: ${r.id}`);const p=passages.get(r.passageId);if(!p||!Number.isInteger(r.start)||!Number.isInteger(r.end)||r.start<0||r.end<=r.start||r.end>p.text.length||p.text.slice(r.start,r.end)!==r.quote||typeof r.quote!=="string"||!r.quote.trim())throw new Error(`Invalid evidence span: ${r.id}`);}
return corpus;}

function fold(text){return text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();}

export function searchCorpus(corpus,query){const tokens=fold(query).trim().split(/\s+/).filter(Boolean);const matches=text=>tokens.every(token=>fold(text).includes(token));return {concepts:corpus.concepts.filter(c=>matches([c.label,...c.aliases].join(" "))),passages:corpus.passages.filter(p=>{const e=corpus.editions.find(e=>e.id===p.editionId);return matches([p.text,p.locator,e.title,e.author].join(" "));})};}

export function connectionsFor(corpus,id){return corpus.relationships.filter(r=>r.review==="reviewed"&&(r.from===id||r.to===id));}

export function evidenceFor(corpus,relationship){const passage=corpus.passages.find(p=>p.id===relationship.passageId);return {passage,edition:corpus.editions.find(e=>e.id===passage.editionId),start:relationship.start,end:relationship.end};}

export function assertPublicCorpus(corpus){validateCorpus(corpus);if(corpus.editions.some(e=>e.rights!=="redistributable"))throw new Error("Public bundle contains material without documented redistribution rights");return corpus;}
