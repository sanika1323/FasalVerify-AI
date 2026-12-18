import { app } from './app';

// English and Marathi strings for navigation and shared UI. Page body copy is English in Phase 1;
// field-facing screens (Phase 4) will be fully bilingual.
const MR: Record<string, string> = {
  'Overview': 'आढावा', 'Intelligence Dashboard': 'इंटेलिजन्स डॅशबोर्ड',
  'Geospatial Intelligence': 'भू-स्थानिक माहिती', 'Geospatial Command Centre': 'भू-स्थानिक नियंत्रण केंद्र', 'Parcel Explorer': 'भूखंड शोधक',
  'Satellite Monitoring': 'उपग्रह निरीक्षण', 'Historical Observation Explorer': 'ऐतिहासिक निरीक्षणे',
  'Agricultural Intelligence': 'कृषी माहिती', 'Crop Intelligence': 'पीक माहिती', 'Crop Distribution': 'पीक वितरण', 'Seasonal Analysis': 'हंगामी विश्लेषण',
  'Verification Operations': 'पडताळणी कामकाज', 'Verification Cases': 'पडताळणी प्रकरणे', 'Case Investigation Workspace': 'प्रकरण तपास',
  'Field Verification': 'क्षेत्रीय पडताळणी', 'Field Mission Planner': 'क्षेत्र मोहीम नियोजन',
  'AI Operations': 'एआय कामकाज', 'FasalAgent Command Centre': 'फसलएजंट केंद्र', 'Agent Workflow Monitor': 'एजंट कार्यप्रवाह', 'AI Explanation Workspace': 'एआय स्पष्टीकरण',
  'Reporting': 'अहवाल', 'Reports Dashboard': 'अहवाल डॅशबोर्ड', 'Report Builder': 'अहवाल तयार करा', 'Historical Analytics': 'ऐतिहासिक विश्लेषण',
  'FasalTrust / Administration': 'फसलट्रस्ट / प्रशासन', 'User Management': 'वापरकर्ता व्यवस्थापन', 'Role & Permission Management': 'भूमिका व परवानग्या',
  'Data Source Management': 'डेटा स्रोत', 'Model Registry': 'मॉडेल नोंदणी', 'Model Approval Centre': 'मॉडेल मंजुरी', 'Audit Trail': 'लेखापरीक्षण नोंदी',
  'System Health': 'प्रणाली स्थिती', 'Application Settings': 'सेटिंग्ज',
  'Search': 'शोधा', 'Notifications': 'सूचना', 'Season': 'हंगाम', 'Sign out': 'बाहेर पडा', 'Settings': 'सेटिंग्ज', 'Demo data': 'डेमो डेटा',
  'Mark all read': 'सर्व वाचले', 'Unread': 'न वाचलेले', 'All': 'सर्व', 'Customise': 'सानुकूल करा', 'Add widget': 'विजेट जोडा', 'Save': 'जतन करा',
  'Cancel': 'रद्द करा', 'Theme': 'थीम', 'Language': 'भाषा', 'Profile': 'प्रोफाइल', 'Collapse': 'लहान करा',
};

export function t(s: string): string {
  return app.get().lang === 'mr' ? MR[s] || s : s;
}
export function useT() {
  app.use((s) => s.lang);
  return t;
}
