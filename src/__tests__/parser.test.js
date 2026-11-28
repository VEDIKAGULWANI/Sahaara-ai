import { describe, expect, it } from 'vitest';
import { normalize } from '../nlp/normalize.js';
import { parseTranscript } from '../nlp/medicalParser.js';

describe('normalize() — Devanagari-first number & lexicon normalization', () => {
  it('converts Devanagari digits and BP slash to canonical tokens', () => {
    expect(normalize('सुनीता पाटिल आठवां महीना बीपी १५०/९५')).toBe(
      'सुनीता पाटिल आठवां MONTH BP 150 BY 95'
    );
  });

  it('converts Hindi & Marathi number words from 0 to 200 including decimals', () => {
    expect(normalize('एक सौ पचास बाय पंचाण्णव')).toBe('150 BY 95');
    expect(normalize('एकशे चाळीस बाय नव्वद')).toBe('140 BY 90');
    expect(normalize('दो सौ बाय शंभर')).toBe('200 BY 100');
    expect(normalize('दीडशे बटा ऐंशी')).toBe('150 BY 80');
    expect(normalize('साढ़े आठ ग्राम हीमोग्लोबिन')).toBe('8.5 ग्राम HB');
    expect(normalize('साडे सात ग्रॅम हिमोग्लोबिन')).toBe('7.5 ग्रॅम HB');
    expect(normalize('saadhe aath gram hb')).toBe('8.5 gram HB');
    expect(normalize('आठ पॉइंट पाच')).toBe('8.5');
    expect(normalize('नऊ पॉईंट दोन')).toBe('9.2');
    expect(normalize('शून्य ते एकशे नव्याण्णव')).toBe('0 ते 199');
  });

  it('keeps खून/रक्त intact in bleeding phrases while mapping HB contextually', () => {
    expect(normalize('खून आ रहा है')).toBe('खून आ रहा है');
    expect(normalize('खून तो नहीं आ रहा')).toBe('खून तो नहीं आ रहा');
    expect(normalize('खून 8.5 ग्राम है')).toBe('HB 8.5 ग्राम है');
  });
});

describe('parseTranscript() — 28 realistic ANC visit transcripts', () => {
  it('1. Hindi Devanagari pre-eclampsia transcript (from brief)', () => {
    const res = parseTranscript(
      'सुनीता पाटिल आठवां महीना बीपी १५०/९५ पैरों में सूजन और चक्कर आ रहे हैं'
    );
    expect(res.patientName).toBe('सुनीता पाटिल');
    expect(res.gestationMonth).toBe(8);
    expect(res.systolicBP).toBe(150);
    expect(res.diastolicBP).toBe(95);
    expect(res.symptoms).toEqual(expect.arrayContaining(['edema', 'dizziness']));
    expect(res.spans.bp).toBeTruthy();
    expect(res.spans.month).toBeTruthy();
  });

  it('2. Hindi Devanagari with all spoken number words', () => {
    const res = parseTranscript(
      'मीरा देवी सातवां महीना ब्लड प्रेशर एक सौ साठ बाय एक सौ दस हीमोग्लोबिन साढ़े आठ ग्राम'
    );
    expect(res.patientName).toBe('मीरा देवी');
    expect(res.gestationMonth).toBe(7);
    expect(res.systolicBP).toBe(160);
    expect(res.diastolicBP).toBe(110);
    expect(res.hemoglobin).toBe(8.5);
  });

  it('3. Hindi Devanagari normal ANC visit with negated danger signs', () => {
    const res = parseTranscript(
      'रेखा शर्मा छठा महीना बीपी ११०/७० खून ग्यारह पॉइंट पांच ग्राम सूजन नहीं है चक्कर नहीं आ रहे'
    );
    expect(res.patientName).toBe('रेखा शर्मा');
    expect(res.gestationMonth).toBe(6);
    expect(res.systolicBP).toBe(110);
    expect(res.diastolicBP).toBe(70);
    expect(res.hemoglobin).toBe(11.5);
    expect(res.symptoms).toEqual([]);
    expect(res.negated).toEqual(expect.arrayContaining(['edema', 'dizziness']));
  });

  it('4. Hindi Devanagari emergency bleeding + convulsions', () => {
    const res = parseTranscript(
      'अनीता वर्मा नौवां महीना बीपी १७० बाय ११५ रक्तस्राव हो रहा है और झटके आ रहे हैं'
    );
    expect(res.patientName).toBe('अनीता वर्मा');
    expect(res.gestationMonth).toBe(9);
    expect(res.systolicBP).toBe(170);
    expect(res.diastolicBP).toBe(115);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['bleeding', 'convulsions'])
    );
  });

  it('5. Hindi Devanagari blurred vision + severe headache + leaking fluid', () => {
    const res = parseTranscript(
      'काजल यादव सातवा महीना बीपी १४५ बटा ९५ धुंधला दिख रहा है तेज सिरदर्द है और पानी गिर रहा है'
    );
    expect(res.gestationMonth).toBe(7);
    expect(res.systolicBP).toBe(145);
    expect(res.diastolicBP).toBe(95);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['blurredVision', 'headache', 'leakingFluid'])
    );
  });

  it('6. Hindi Devanagari reduced fetal movement + severe abdominal pain', () => {
    const res = parseTranscript(
      'सीमा कुमारी आठवां महीना बच्चा कम हिल रहा है और पेट में तेज दर्द है'
    );
    expect(res.patientName).toBe('सीमा कुमारी');
    expect(res.gestationMonth).toBe(8);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['reducedFetalMovement', 'severeAbdominalPain'])
    );
  });

  it('7. Hindi Devanagari baby not moving ("बच्चा नहीं हिल रहा") is positive reducedFetalMovement', () => {
    const res = parseTranscript(
      'पूजा सिंह नौवां महीना बीपी १२०/८० बच्चा नहीं हिल रहा है'
    );
    expect(res.symptoms).toContain('reducedFetalMovement');
    expect(res.negated).not.toContain('reducedFetalMovement');
  });

  it('8. Hindi Devanagari fever + weakness + breathlessness', () => {
    const res = parseTranscript(
      'सविता बाई पांचवा महीना बुखार है बहुत कमजोरी है और सांस फूल रही है एचबी 6.8'
    );
    expect(res.patientName).toBe('सविता बाई');
    expect(res.gestationMonth).toBe(5);
    expect(res.hemoglobin).toBe(6.8);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['fever', 'weakness', 'breathlessness'])
    );
  });

  it('9. Hindi positional BP ("ऊपर का ... नीचे का ...")', () => {
    const res = parseTranscript(
      'पेशेंट का नाम गीता पटेल चौथा महीना ऊपर का बीपी 138 और नीचे का 88 है'
    );
    expect(res.patientName).toBe('गीता पटेल');
    expect(res.gestationMonth).toBe(4);
    expect(res.systolicBP).toBe(138);
    expect(res.diastolicBP).toBe(88);
  });

  it('10. Marathi Devanagari anaemia visit with number words and decimal Hb', () => {
    const res = parseTranscript(
      'कविता शिंदे सातव्या महिन्यात रक्तदाब एकशे चाळीस बाय नव्वद हिमोग्लोबिन साडे सात ग्रॅम पायांना सूज आहे'
    );
    expect(res.patientName).toBe('कविता शिंदे');
    expect(res.gestationMonth).toBe(7);
    expect(res.systolicBP).toBe(140);
    expect(res.diastolicBP).toBe(90);
    expect(res.hemoglobin).toBe(7.5);
    expect(res.symptoms).toContain('edema');
  });

  it('11. Marathi Devanagari explicit patient name ("पेशंटचे नाव ...") and danger signs', () => {
    const res = parseTranscript(
      'पेशंटचे नाव मंगल कदम आठवा महिना वरचा १६० खालचा ११० डोकेदुखी आणि अंधुक दिसतं'
    );
    expect(res.patientName).toBe('मंगल कदम');
    expect(res.gestationMonth).toBe(8);
    expect(res.systolicBP).toBe(160);
    expect(res.diastolicBP).toBe(110);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['headache', 'blurredVision'])
    );
  });

  it('12. Marathi Devanagari dizziness + breathlessness + weakness + fever', () => {
    const res = parseTranscript(
      'प्रिया जाधव सहावा महिना बीपी १२५/८० चक्कर येते दम लागतो अशक्तपणा आणि ताप आहे'
    );
    expect(res.patientName).toBe('प्रिया जाधव');
    expect(res.gestationMonth).toBe(6);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['dizziness', 'breathlessness', 'weakness', 'fever'])
    );
  });

  it('13. Marathi Devanagari emergency bleeding + convulsions + leaking fluid', () => {
    const res = parseTranscript(
      'लता भोसले आठव्या महिन्यात अंगावरून जाणे सुरू आहे आकडी येते आणि पाणी गळतंय'
    );
    expect(res.gestationMonth).toBe(8);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['bleeding', 'convulsions'])
    );
  });

  it('14. Marathi Devanagari leaking fluid ("पाणी जाणे") + reduced fetal movement + severe abdominal pain', () => {
    const res = parseTranscript(
      'राधा पवार नववा महिना बाळाची हालचाल कमी आहे पोटात खूप दुखतं आणि पाणी जाते आहे'
    );
    expect(res.patientName).toBe('राधा पवार');
    expect(res.gestationMonth).toBe(9);
    expect(res.symptoms).toEqual(
      expect.arrayContaining([
        'reducedFetalMovement',
        'severeAbdominalPain',
        'leakingFluid',
      ])
    );
  });

  it('15. Marathi Devanagari negated symptoms with नाही', () => {
    const res = parseTranscript(
      'सुमन कांबळे पाचवा महिना बीपी ११८/७६ रक्तस्राव नाही डोकेदुखी नाही आहे पायांना सूज नाही'
    );
    expect(res.gestationMonth).toBe(5);
    expect(res.systolicBP).toBe(118);
    expect(res.diastolicBP).toBe(76);
    expect(res.symptoms).toEqual([]);
    expect(res.negated).toEqual(
      expect.arrayContaining(['bleeding', 'headache', 'edema'])
    );
  });

  it('16. Marathi Devanagari weeks and compound numbers', () => {
    const res = parseTranscript(
      'रेश्मा कुलकर्णी बत्तीस आठवडे बीपी एकशे अठ्ठावीस बाय ऐंशी आठ पॉइंट पाच ग्रॅम रक्त'
    );
    expect(res.patientName).toBe('रेश्मा कुलकर्णी');
    expect(res.gestationWeeks).toBe(32);
    expect(res.gestationMonth).toBe(8);
    expect(res.systolicBP).toBe(128);
    expect(res.diastolicBP).toBe(80);
    expect(res.hemoglobin).toBe(8.5);
  });

  it('17. Romanized Hinglish pre-eclampsia with number words and saadhe aath', () => {
    const res = parseTranscript(
      'Sunita Patil aathva mahina BP ek sau pachas by pachanve, hb saadhe aath gram, pairon mein sujan aur chakkar, khoon nahi aa raha'
    );
    expect(res.patientName).toBe('Sunita Patil');
    expect(res.gestationMonth).toBe(8);
    expect(res.systolicBP).toBe(150);
    expect(res.diastolicBP).toBe(95);
    expect(res.hemoglobin).toBe(8.5);
    expect(res.symptoms).toEqual(expect.arrayContaining(['edema', 'dizziness']));
    expect(res.negated).toContain('bleeding');
  });

  it('18. Romanized Hinglish emergency bleeding + convulsions + negated headache', () => {
    const res = parseTranscript(
      'patient ka naam Fatima Bi, 9th month, BP 165/112, bleeding ho rahi hai, jhatke aa rahe hain, sir dard nahi hai'
    );
    expect(res.patientName).toBe('Fatima Bi');
    expect(res.gestationMonth).toBe(9);
    expect(res.systolicBP).toBe(165);
    expect(res.diastolicBP).toBe(112);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['bleeding', 'convulsions'])
    );
    expect(res.negated).toContain('headache');
  });

  it('19. Romanized Hinglish weeks ("32 hafte" -> month 8) + leaking + severe abdominal pain', () => {
    const res = parseTranscript(
      'Neha Gupta 32 hafte BP upar ka 142 niche ka 92 paani gir raha hai aur pet mein tez dard hai'
    );
    expect(res.patientName).toBe('Neha Gupta');
    expect(res.gestationWeeks).toBe(32);
    expect(res.gestationMonth).toBe(8);
    expect(res.systolicBP).toBe(142);
    expect(res.diastolicBP).toBe(92);
    expect(res.symptoms).toEqual(
      expect.arrayContaining(['leakingFluid', 'severeAbdominalPain'])
    );
  });

  it('20. Romanized Hinglish blurred vision + reduced fetal movement + breathlessness', () => {
    const res = parseTranscript(
      'Kiran Devi satva mahina dhundhla dikh raha hai bachcha kam hil raha hai aur saans phool rahi hai'
    );
    expect(res.patientName).toBe('Kiran Devi');
    expect(res.gestationMonth).toBe(7);
    expect(res.symptoms).toEqual(
      expect.arrayContaining([
        'blurredVision',
        'reducedFetalMovement',
        'breathlessness',
      ])
    );
  });

  it('21. Romanized Hinglish fever + weakness + bare BP pair', () => {
    const res = parseTranscript(
      'Asha Yadav nauva mahina BP 130 85 bukhar aur kamzori hai hb 9 point 2'
    );
    expect(res.patientName).toBe('Asha Yadav');
    expect(res.gestationMonth).toBe(9);
    expect(res.systolicBP).toBe(130);
    expect(res.diastolicBP).toBe(85);
    expect(res.hemoglobin).toBe(9.2);
    expect(res.symptoms).toEqual(expect.arrayContaining(['fever', 'weakness']));
  });

  it('22. Negation within 3 tokens vs affirmative symptom before clause break', () => {
    const res = parseTranscript(
      'सूजन है लेकिन बुखार नहीं है और ब्लीडिंग तो बिल्कुल नहीं है'
    );
    expect(res.symptoms).toContain('edema');
    expect(res.negated).toEqual(expect.arrayContaining(['fever', 'bleeding']));
    expect(res.symptoms).not.toContain('fever');
    expect(res.symptoms).not.toContain('bleeding');
  });

  it('23. Negation beyond 3 tokens does not negate an earlier symptom', () => {
    const res = parseTranscript(
      'चक्कर सुबह से लगातार आ रहे हैं अभी कोई समस्या नहीं'
    );
    expect(res.symptoms).toContain('dizziness');
    expect(res.negated).not.toContain('dizziness');
  });

  it('24. Missing patient name with leading greeting/pronoun does not pollute name', () => {
    const res = parseTranscript(
      'नमस्ते दीदी आज गर्भवती महिला का बीपी १३२/८४ है और पाँचवाँ महीना है'
    );
    expect(res.patientName).toBeNull();
    expect(res.gestationMonth).toBe(5);
    expect(res.systolicBP).toBe(132);
    expect(res.diastolicBP).toBe(84);
  });

  it('25. Early gestation ordinals 1st, 2nd, 3rd in Hindi and Marathi', () => {
    expect(parseTranscript('सीता पहला महीना बीपी 110/70').gestationMonth).toBe(1);
    expect(parseTranscript('गीता दुसरा महिना बीपी 110/70').gestationMonth).toBe(2);
    expect(parseTranscript('रीता तीसरा महीना बीपी 110/70').gestationMonth).toBe(3);
  });

  it('26. Inline BP self-correction picks latest BP', () => {
    const res = parseTranscript(
      'मधु देवी सातवां महीना बीपी 130 बाय 80 नहीं 146 बाय 94 है'
    );
    expect(res.systolicBP).toBe(146);
    expect(res.diastolicBP).toBe(94);
  });

  it('27. Implausible BP value (150 by 950) is extracted so validator can flag re-ask', () => {
    const res = parseTranscript('सुनीता आठवां महीना बीपी १५० बाय ९५०');
    expect(res.systolicBP).toBe(150);
    expect(res.diastolicBP).toBe(950);
  });

  it('28. Spans match valid substrings of the original transcript', () => {
    const text = 'सुनीता पाटिल आठवां महीना बीपी १५०/९५ हीमोग्लोबिन साढ़े आठ पैरों में सूजन';
    const res = parseTranscript(text);
    expect(text.slice(...res.spans.name)).toBe('सुनीता पाटिल');
    expect(text.slice(...res.spans.month)).toBe('आठवां महीना');
    expect(text.slice(...res.spans.bp)).toBe('बीपी १५०/९५');
    expect(text.slice(...res.spans.hb)).toBe('हीमोग्लोबिन साढ़े आठ');
    expect(text.slice(...res.spans.edema)).toBe('पैरों में सूजन');
  });
});
