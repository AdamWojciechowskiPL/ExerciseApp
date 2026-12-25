import CANONICAL_VALUES from '../shared/wizard-canonical-values.js';

export const WIZARD_CANONICAL = CANONICAL_VALUES;

export const HOBBY_OPTIONS = [
    { val: 'cycling', label: '🚴 Rower' },
    { val: 'running', label: '🏃 Bieganie' },
    { val: 'swimming', label: '🏊 Pływanie' },
    { val: 'gym', label: '🏋️ Siłownia' },
    { val: 'yoga', label: '🧘 Joga' },
    { val: 'walking', label: '🚶 Spacery' },
    { val: 'none', label: '❌ Brak' }
].filter(opt => WIZARD_CANONICAL.hobby.includes(opt.val));

// Rozpoznania z regułami bezpieczeństwa. Pozostałe czekają na zatwierdzenie przez fizjoterapeutę
// (docs/reguly-rozpoznan-projekt.md); do tego czasu użytkownik wybiera „Inne rozpoznanie”.
export const APPROVED_DIAGNOSES = new Set([
    'disc_herniation', 'spondylolisthesis', 'chondromalacia', 'meniscus_tear', 'knee_oa', 'other', 'none'
]);

export const MEDICAL_DIAGNOSIS_OPTIONS = [
    { val: 'scoliosis', label: 'Skolioza' },
    { val: 'disc_herniation', label: 'Dyskopatia / przepuklina krążka' },
    { val: 'stenosis', label: 'Stenoza kanału' },
    { val: 'facet_syndrome', label: 'Stawy międzykręgowe' },
    { val: 'piriformis', label: 'Mięsień gruszkowaty' },
    { val: 'spondylolisthesis', label: 'Kręgozmyk' },
    { val: 'chondromalacia', label: 'Chondromalacja / ból rzepki' },
    { val: 'meniscus_tear', label: 'Uszkodzenie łąkotki' },
    { val: 'acl_rehab', label: 'ACL (rehabilitacja)' },
    { val: 'mcl_rehab', label: 'MCL (rehabilitacja)' },
    { val: 'lcl_rehab', label: 'LCL (rehabilitacja)' },
    { val: 'knee_oa', label: 'Choroba zwyrodnieniowa kolana' },
    { val: 'jumpers_knee', label: 'Kolano skoczka' },
    { val: 'other', label: 'Inne rozpoznanie' },
    { val: 'none', label: 'Brak rozpoznania' }
].filter(opt => WIZARD_CANONICAL.medical_diagnosis.includes(opt.val));

export const RESTRICTION_OPTIONS = [
    { val: 'foot_injury', label: '🦶 Uraz stopy (bez obciążania)' },
    { val: 'no_kneeling', label: '🚫 Nie mogę klęczeć' },
    { val: 'no_deep_squat', label: '🚫 Zakaz głębokich przysiadów' },
    { val: 'no_floor_sitting', label: 'Nie usiądę na podłodze' },
    { val: 'no_twisting', label: 'Ból przy skrętach' },
    { val: 'no_high_impact', label: 'Zakaz skoków' },
    { val: 'none', label: 'Brak' }
].filter(opt => WIZARD_CANONICAL.physical_restrictions.includes(opt.val));
