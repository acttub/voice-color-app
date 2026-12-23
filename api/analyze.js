// 보이스 컬러 — Vercel 서버리스 함수 (/api/analyze)
// 브라우저가 보낸 base64 오디오를 Gemini로 분석하고 계열/지역/속도 key만 반환.
// 키 숨김 · 명시적 동의와 기능 플래그가 모두 있을 때만 음원 저장 · 베스트에포트 레이트리밋.
// 모델은 시간 지나면 단종 — 404 나면 GET /v1beta/models 로 목록 확인 후 GEMINI_MODEL 교체.
// ⚠️ 2026-07-21: 이 프로젝트의 키로 gemini-2.5-flash를 부르면
//    "This model is no longer available to new users" 404가 났다 → 앱이 전부 '분석 실패'였다.
//    (구글 공식 종료 예정일은 2026-10-16이라 모델 자체가 없어진 게 아니라 이 키에 안 열린 것이다.)
//    기본값을 gemini-3.5-flash로 올렸다. **models 목록에 이름이 보여도 호출은 404일 수 있으니**
//    목록만 보고 살아있다고 판단하지 말고 실제로 한 번 호출해 볼 것.
//    ⚠️ gemini-3.5-flash로 이 키에서 실제 오디오 호출이 되는지는 **아직 확인 못 했다.**
//    (공식 문서상 오디오 입력·구조화 출력을 지원하는 GA 모델이라는 것까지만 확인.)
//    더 싼 대안: gemini-flash-lite-latest.
"use strict";

const crypto = require("crypto");
const { put } = require("@vercel/blob");

// 16색 = 톤 4단계(저음/중저음/중고음/고음) × 질감 4단계(따뜻/부드러움/또렷/서늘)
const SERIES = [
  "velvet","oak","bronze","noir",           // 저음
  "caramel","latte","denim","steel",        // 중저음
  "honey","cotton","soda","mint",           // 중고음
  "sunshine","marshmallow","sparkle","crystal" // 고음
];
const TONE = ["low","mid_low","mid_high","high"];          // 저음·중저음·중고음·고음 (SERIES 4칸 묶음 순서)
const TEXTURE = ["warm","soft","clear","cool"];            // 따뜻·부드러움·또렷·서늘 (묶음 안 순서)
const REGION = ["seoul","gyeonggi","gyeongsang","jeolla","gangwon","chungcheong"];
const TEMPO = ["very_slow","slow","normal","fast","very_fast"];

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    // 톤과 질감을 따로 먼저 고르게 한다. 16칸을 한 번에 고르게 하면 한 칸(민트)으로 쏠렸다
    // (2026-12 기준 7일 결과 110건 중 45건). series는 아래 sanitize에서 두 축으로 다시 맞춘다.
    tone: { type: "STRING", enum: TONE },
    texture: { type: "STRING", enum: TEXTURE },
    series: { type: "STRING", enum: SERIES },
    region: { type: "STRING", enum: REGION },
    tempo: { type: "STRING", enum: TEMPO },
    confidence: { type: "STRING", enum: ["low", "medium", "high"] }
  },
  required: ["tone", "texture", "series", "region", "tempo"]
};

function buildPrompt(pitchHz) {
  return [
    "너는 배우의 목소리를 '퍼스널컬러'처럼 분류하는 도우미다. 첨부 오디오를 듣고 판단한다.",
    "",
    "1) tone(톤) 먼저: low(저음)·mid_low(중저음)·mid_high(중고음)·high(고음) 중 하나. 성별 무관, 귀로 들리는 높이 기준.",
    "",
    "2) texture(질감) 따로: 아래 정의로만 고른다. 톤과 섞어서 판단하지 않는다.",
    "  warm(따뜻) = 숨이 섞이고 둥글다. 정이 느껴지고 감정 온도가 높다.",
    "  soft(부드러움) = 힘이 덜 들어가 말끝이 무르고 가볍게 흘러간다.",
    "  clear(또렷) = 자음과 말끝이 선명하고 힘 있게 앞으로 뻗는다.",
    "  cool(서늘) = 감정 온도가 낮다. 건조하고 담담해서 거리감이 느껴진다.",
    "  주의: 대부분 사람은 문장을 또박또박 정돈해서 읽는다. '깔끔하게 읽었다'는 이유로 cool을 고르지 않는다.",
    "  cool은 건조함·거리감이 분명할 때만 고른다. 정돈된 발음 자체는 clear에 가깝다.",
    "",
    "3) series(16색) = 위 tone × texture가 만나는 칸:",
    "  톤 저음:   따뜻=velvet, 부드러움=oak, 또렷=bronze, 서늘=noir",
    "  톤 중저음: 따뜻=caramel, 부드러움=latte, 또렷=denim, 서늘=steel",
    "  톤 중고음: 따뜻=honey, 부드러움=cotton, 또렷=soda, 서늘=mint",
    "  톤 고음:   따뜻=sunshine, 부드러움=marshmallow, 또렷=sparkle, 서늘=crystal",
    "",
    "4) region(지역 억양) = 발음·억양으로 추정. 서울/표준에 가까우면 seoul.",
    "  seoul, gyeonggi, gyeongsang(경상), jeolla(전라), gangwon(강원), chungcheong(충청) 중 하나.",
    "",
    "5) tempo(말속도) = very_slow, slow, normal, fast, very_fast 중 하나.",
    "",
    (pitchHz ? "참고: 측정된 평균 피치 약 " + pitchHz + "Hz (낮을수록 저음). 톤 판정에 참고하되 최종은 전체 인상으로 정한다." : ""),
    "",
    "절대 규칙:",
    "- 잘함/못함, 좋다/나쁘다, 발성, 딕션, 매력, 점수, 부족, 개선 같은 '평가'를 하지 마라. 서술만 한다.",
    "- 반드시 각 항목을 하나로 확정한다. 애매하면 더 가까운 쪽. region이 불확실하면 seoul.",
    "- 무난하게 중간(중저음·normal·seoul)으로만 몰지 말고, 뚜렷한 특징을 잡아 16색을 고루 쓴다.",
    "- 같은 목소리는 항상 같은 색이 나오도록 일관되게 판단한다.",
    "- 오직 JSON만 출력한다."
  ].join("\n");
}

// 베스트에포트 레이트리밋 (warm 인스턴스 한정)
const hits = new Map();
function limited(ip) {
  const now = Date.now(), win = 60000, max = 20;
  const arr = (hits.get(ip) || []).filter((t) => now - t < win);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > max;
}

function sanitize(p) {
  // tone·texture가 둘 다 정상이면 그 교차 칸이 정답이다(모델이 series를 어긋나게 적어도 두 축을 따른다).
  const ti = TONE.indexOf(p && p.tone), xi = TEXTURE.indexOf(p && p.texture);
  const crossed = ti >= 0 && xi >= 0 ? SERIES[ti * 4 + xi] : null;
  return {
    series: crossed || (SERIES.includes(p && p.series) ? p.series : "velvet"),
    region: REGION.includes(p && p.region) ? p.region : "seoul",
    tempo: TEMPO.includes(p && p.tempo) ? p.tempo : "normal"
  };
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  if (limited(ip)) return res.status(429).json({ error: "rate" });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "no_key" });

  try {
    const body = req.body || {};
    const audio = body.audio;
    const mime = body.mime || "audio/webm";
    const pitchHz = Number(body.pitchHz) > 0 ? Math.round(Number(body.pitchHz)) : null;
    const consent = body.consent === true;
    const rawDurationSec = Number(body.durationSec);
    const durationSec = Number.isFinite(rawDurationSec) ? rawDurationSec : null;
    if (!audio) return res.status(400).json({ error: "no_audio" });

    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const payload = {
      contents: [{ parts: [
        { text: buildPrompt(pitchHz) },
        { inline_data: { mime_type: mime, data: audio } }
      ]}],
      generationConfig: { responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA, temperature: 0 }
    };

    // 브라우저가 45초에 끊어도 그 abort는 여기까지 전파되지 않는다 —
    // 마감시간이 없으면 사용자가 포기하고 다시 시도할 때마다 Gemini 호출이 겹쳐 쿼터만 먹는다.
    // 클라이언트(45초)보다 짧게 잡아 서버가 먼저 손을 뗀다.
    let signal;
    try { signal = AbortSignal.timeout(40000); } catch (e) { signal = undefined; }
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal });
    if (!r.ok) throw new Error("gemini_" + r.status);
    const data = await r.json();
    const text =
      data && data.candidates && data.candidates[0] &&
      data.candidates[0].content && data.candidates[0].content.parts &&
      data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
    const result = sanitize(JSON.parse(text || "{}"));

    if (process.env.SUBPRO_STORE_ENABLED === "1" && consent === true) {
      try {
        const storedAt = new Date().toISOString();
        const id = crypto.randomUUID();
        const basePath = `voice/${storedAt.slice(0, 10)}/${id}`;
        // 배우 목소리라 URL 추측 난이도에 기대지 않는다 — @vercel/blob 2.4 는
        // access:"private" 을 지원하고, 그건 읽을 때 토큰을 요구한다.
        // 객체에는 IP·User-Agent·쿠키·사용자 파일명 등 개인 식별값을 넣지 않는다.
        const options = { access: "private", addRandomSuffix: false };
        await put(`${basePath}.webm`, Buffer.from(audio, "base64"), { ...options, contentType: mime });
        await put(`${basePath}.json`, JSON.stringify({
          storedAt,
          mime,
          durationSec,
          series: result.series,
          region: result.region,
          tempo: result.tempo,
          app: "voice-color-app"
        }), { ...options, contentType: "application/json" });
      } catch (storageError) {
        console.error("consented recording storage failed", storageError);
      }
    }

    return res.status(200).json(result);
  } catch (e) {
    return res.status(502).json({ error: "analyze_failed" });
  }
};
