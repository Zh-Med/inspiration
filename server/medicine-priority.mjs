// Match concepts once per record. These are editorial signals, never clinical evidence.
const digestive = /\b(?:gastroenter\w*|gastrointestinal|gastric|gastritis|intestin\w*|gut(?! (?:feeling|instinct|check|reaction))|crohn|colitis|inflammatory bowel disease|IBD|hepati\w*|hepatology|liver|cirrhosis|pancrea\w*|biliary|o?esophag\w*|endoscop\w*|colonoscopy|colorectal|MASLD)\b/i;
const cardiac = /\b(?:cardiac|cardiolog\w*|cardiovascular|heart failure|heart disease|coronary|myocardi\w*|cardiomyopath\w*|atrial fibrillation|arrhythmia\w*|atherosclero\w*|hypertension|aortic stenosis|echocardiogra\w*|HFpEF|HFrEF)\b/i;
const mechanism = /\b(?:pathophysiolog\w*|pathogenes\w*|pathogenic mechanisms?|mechanis(?:ms?|tic)|signall?ing|molecular pathways?|disease progression|remodell?ing|dysfunction|fibrosis|barrier integrity)\b/i;
const drug = /\b(?:drug (?:discovery|development|targets?|candidates?)|target (?:discovery|identification|validation|engagement)|therapeutic targets?|pharmacolog\w*|inhibitors?|antagonists?|agonists?|monoclonal antibod(?:y|ies)|small molecules?|dose[- ](?:finding|ranging)|first.in.human|phase (?:[123]|i{1,3})[ab]?|placebo)\b/i;
const technique = /\b(?:endoscop\w*|colonoscopy|elastography|echocardiogra\w*|cardiac imaging|cardiac magnetic resonance|fractional flow reserve|coronary flow reserve|coronary angiography)\b/i;
const study = /\b(?:randomi[sz]ed|double.blind|prospective|cohort|multicent(?:er|re)|human tissue|patient.derived|loss.of.function|knockout)\b/i;

export function specialty(text){
  return {digestive:digestive.test(text),cardiac:cardiac.test(text)};
}

export function medicinePriority(event,date){
  const title = event.title || '', text = title+' '+(event.excerpt || '');
  const fields = specialty(text), focus = specialty(title);
  const signals = {
    ...fields, mechanism:mechanism.test(text), drug:drug.test(text), technique:technique.test(text),
    study:study.test(text), abstract:event.abstractComplete===true
  };
  // A tool used once in the methods or a target suggested in closing is a
  // weaker signal than the research question itself.
  const primary = [mechanism,drug,technique].some(rule=>rule.test(title));
  const focusTopic = /\b(?:pathophysiolog\w*|pathogenesis|drug (?:development|discovery)|target (?:discovery|validation)|first[- ]in[- ]human|dose[- ]finding)\b/i.test(text);
  const age = (Date.parse(date)-Date.parse(event.articlePublishedAt||event.publishedAt))/86400000;
  const freshness = age<7 ? 4 : age<14 ? 2 : 0;
  const score = (focus.digestive || focus.cardiac ? 12 : fields.digestive || fields.cardiac ? 5 : 0)
    + (signals.abstract ? 12 : 0) + (signals.mechanism ? 8 : 0) + (signals.drug ? 8 : 0)
    + (signals.technique ? 2 : 0) + (signals.study ? 3 : 0) + (primary ? 6 : 0)
    + (focusTopic ? 5 : 0) + freshness;
  return {score,signals};
}
