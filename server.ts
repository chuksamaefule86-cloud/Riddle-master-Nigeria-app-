import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { FALLBACK_RIDDLES } from "./src/fallbackRiddles";
import { Riddle } from "./src/types";

// Load environment variables
dotenv.config();

let aiClient: GoogleGenAI | null = null;

// Lazy initialize Gemini clients
function getAI(): GoogleGenAI | null {
  if (!aiClient) {
    const key = process.env.GEMINI_API_KEY;
    if (key && key !== "MY_GEMINI_API_KEY") {
      try {
        aiClient = new GoogleGenAI({
          apiKey: key,
          httpOptions: {
            headers: {
              "User-Agent": "aistudio-build",
            },
          },
        });
      } catch (e) {
        console.error("Failed to initialize GoogleGenAI client:", e);
      }
    }
  }
  return aiClient;
}

const app = express();
const PORT = 3000;

app.use(express.json());

// API: Generate a personalized riddle using AI (or fall back to curated database)
app.post("/api/generate-riddle", async (req, res) => {
  try {
    const {
      age,
      schoolLevel,
      interests = [],
      difficulty = "Medium",
      category,
      completedRiddleIds = [],
      isNigerian = true,
      level = 1,
    } = req.body;

    const ai = getAI();

    // If AI is not available, find a match in fallback riddles
    if (!ai) {
      console.log("Serving offline/default fallback riddle.");
      const availableFallbacks = FALLBACK_RIDDLES.filter(
        (r) => !completedRiddleIds.includes(r.id)
      );
      const pool = availableFallbacks.length > 0 ? availableFallbacks : FALLBACK_RIDDLES;
      
      const poolWithCategory = category
        ? pool.filter((r) => r.category.toLowerCase().includes(category.toLowerCase()))
        : pool;
      
      let finalPool = poolWithCategory;
      if (category && finalPool.length === 0) {
        // If all in this category were completed, reset completion check for this category to avoid category leaks
        finalPool = FALLBACK_RIDDLES.filter((r) => r.category.toLowerCase().includes(category.toLowerCase()));
      }
      
      // Try to find a fitting difficulty inside our filtered pool
      let match = finalPool.find((r) => r.difficulty === difficulty);
      if (!match) {
        match = finalPool[Math.floor(Math.random() * finalPool.length)];
      }
      return res.json({ riddle: match, mode: "offline" });
    }

    // Build the personalized prompt
    const interestsStr = interests.length > 0 ? interests.join(", ") : "general fun, puzzles";
    
    // Check if we are doing a daily proverb or custom Nigerian Proverb category
    const categoryLower = category ? category.toLowerCase().trim() : "";
    const isProverbsRequested = categoryLower.includes("proverb") || categoryLower.includes("nigerian proverbs");

    let separationInstruction = "";
    let categoryFocus = "";
    let finalCategory = category || "General";

    if (isProverbsRequested) {
      finalCategory = "Nigerian Proverbs";
      categoryFocus = "Strictly focus on the core category: Nigerian Proverbs.";
      separationInstruction = `STRICT CATEGORY ISOLATION RULE: The question MUST be based on Nigerian Proverbs alone! Generate ONLY traditional, classic, or popular proverbs of Nigerian origin. The question must test the player's knowledge of the proverb's deep cultural wisdom, metaphorical representation, or require completing the proverb phrase (such as \"A child who washes their hands...\"). Absolutely DO NOT generate general riddles, geography, school science, movie questions, or Afrobeat songs. This is exclusively a Proverbs section.`;
    } else if (categoryLower.includes("school") || categoryLower.includes("jamb") || categoryLower.includes("knowledge")) {
      finalCategory = "School Knowledge";
      categoryFocus = "Strictly focus on JAMB Critical Thinkers / exam questions.";
      separationInstruction = `STRICT CATEGORY ISOLATION RULE: The questions under this section MUST be actual JAMB style questions (Joint Admissions and Matriculation Board style exam questions) focusing on school subjects or academic concepts. This includes English verbal analogies (e.g. Zenith is to Nadir as...), mathematics logic, sequence puzzles (e.g. 2, 6, 12, 20...), and clear critical thinking. Absolutely DO NOT generate celebrity news, pop music lyrics, movies, Eko yellow buses, or proverbs. Keep it completely academic and university-prep classroom style.`;
    } else if (categoryLower.includes("pop") || categoryLower.includes("nollywood") || categoryLower.includes("music") || categoryLower.includes("afrobeat")) {
      finalCategory = "Pop Culture";
      categoryFocus = "Strictly focus on Nollywood & Afrobeat.";
      separationInstruction = `STRICT CATEGORY ISOLATION RULE: This is the Nollywood & Afrobeat section. The questions MUST be 100% about Nollywood films, iconic Nigerian actors/actresses/directors, or Afrobeat/Afropop music (such as Wizkid/Starboy, Davido, Burna Boy, Asake, Tems, Rema, Fela Kuti, song names, hit records, movie names, or celebrity pop trends). Absolutely NO academic science, NO math sequences, NO general riddles, and NO proverbs. Keep it completely in the realm of entertainment and music.`;
    } else if (categoryLower.includes("culture") || categoryLower.includes("wazobia") || categoryLower.includes("tradition")) {
      finalCategory = "Nigerian Culture";
      categoryFocus = "Strictly focus on Wazobia traditional culture.";
      separationInstruction = `STRICT CATEGORY ISOLATION RULE: This is the Wazobia Culture section. The questions MUST relate to traditional heritages, custom attire (Agbada, Gele, Isiagu), customs, native languages (Yoruba, Igbo, Hausa, etc.), tribal history, local native folklore, or indigenous tribal delicacies (Egusi, Pounded Yam, Amala, Tuwo, Suya). Absolutely DO NOT mention Lagos bus names, modern global pop singers, or academic math exams. Focus strictly on custom Wazobia ethnicity and culture.`;
    } else if (categoryLower.includes("geography") || categoryLower.includes("eko") || categoryLower.includes("lagos") || categoryLower.includes("map")) {
      finalCategory = "Nigerian Geography";
      categoryFocus = "Strictly focus on Eko Lagos Chronicles.";
      separationInstruction = `STRICT CATEGORY ISOLATION RULE: This is the Eko Lagos Chronicles section. The questions MUST focus on the city of Lagos, Eko transit, Danfo and yellow buses, BRT, local slangs ('gbagbe', 'no dey dull', 'shine your eye'), Oba of Lagos, landmark locations (Third Mainland Bridge, Lekki Toll Gate, National Theatre, Victoria Island, Ikeja computer village), or Eyo Festival. Absolutely DO NOT ask about general global geography, pop music stars, or academic physics/verbal analogies. Keep it highly localized to Lagos life and transit.`;
    } else {
      // Main Part of the App!
      // "The riddles from the main part of the app should be riddles that get harder at each level."
      let levelDifficultyExplanation = "";
      if (level === 1) {
        levelDifficultyExplanation = "Level 1 (Beginner): The riddle must be very easy and simple. Straightforward clues, friendly language, basic common objects or animals, with no tricky double meanings.";
      } else if (level === 2) {
        levelDifficultyExplanation = "Level 2 (Explorer): The riddle should be easy but requires small logical connections or minor lateral thinking. Standard common nouns.";
      } else if (level === 3) {
        levelDifficultyExplanation = "Level 3 (Thinker): The riddle should require intermediate level thinking, incorporating moderate metaphors, double meanings, or culture/wordplay.";
      } else if (level === 4) {
        levelDifficultyExplanation = "Level 4 (Genius): The riddle must be challenging and tricky, with clever double meanings, high verbal abstraction, or deceptive framing.";
      } else {
        levelDifficultyExplanation = `Level ${level} (Elite Master): The riddle MUST be exceptionally difficult, utilizing sophisticated wordplay, heavy misdirection, multi-layered logic, and high cultural/geographical depth to test elite players.`;
      }

      categoryFocus = `Strictly focus on main adaptive riddles matching the user's intelligence level.`;
      separationInstruction = `STRICT PROGRESSION RULE: The user is playing the main adaptive challenge part of the app. The riddles generated MUST get progressively harder at each level to match the user's level progression.
The user is currently at Level: ${level} (calculated from XP).
Generate a riddle adjusted to the following criteria:
- Main User Level: ${level}
- Target Challenge Standard: ${levelDifficultyExplanation}
- Difficulty category requested: ${difficulty}

STRICT SEPARATION: Do NOT generate any proverbs or proverb completions. Only generate a true interactive riddle puzzle (\"What am I?\", \"Who am I?\", or a logical mystery).`;
    }

    const nigerianContext = isNigerian 
      ? "Since the user is playing Riddle Master Nigeria, integrate rich Nigerian-themed culture, landmarks, history, foods, or schools but keep it fun and highly engaging."
      : "Provide global or generally accessible jokes, logic puzzles, or science-math-tech riddles.";

    const prompt = `You are Riddle Master Nigeria, an intelligent, humorous, and culturally-rich riddle generator.
Generate a cohesive, creative multiple-choice riddle tailored for a user with the following profile:
- Age: ${age} years old
- School Level: ${schoolLevel}
- Interests: ${interestsStr}
- Current Level: Level ${level}
- Difficulty requested: ${difficulty}
- Specific Category context requested: ${category || "Any"}

Requirements:
1. ${categoryFocus}
2. ${nigerianContext}
3. ${separationInstruction}
4. Adjust language complexity, puzzle abstraction, and references to suit the user's age (${age}) and school level (${schoolLevel}).
5. Ensure the riddle has a clear, clever, unambiguous correct answer.
6. Create exactly 4 multiple-choice options (options A, B, C, D) as an array of 4 strings under the key "options". One of these options MUST be the exactly correct answer, and the other 3 must be plausible and distinct distractors. Do not prefix options with letters in the JSON array (i.e. return ["Option 1", "Option 2", ...] not ["A) Option 1", ...]).
7. Create a helpful, intriguing hint that offers clues without spoiling or revealing the answer.
8. Provide an educational, highly engaging explanation that teaches the user a cool fact (especially explanation in Nigerian context, values, or origin story of the proverb or fact).
9. List 2 to 4 'acceptableAnswers' (synonyms, alternate spellings, common abbreviations, or common Nigerian slang/spellings for word items) for liberal matching.
10. Extremely important: DO NOT repeat any of these previously completed riddle questions: ${JSON.stringify(completedRiddleIds)}.

Output must be return in VALID RAW JSON format only. No markdown ticks, no surrounding codeblock wraps, no commentary.
Format:
{
  "id": "riddle_gen_${Date.now()}_${Math.floor(Math.random() * 1000)}",
  "question": "The riddle question text here",
  "correctAnswer": "The official concise answer matching one of the options",
  "options": ["First Choice", "Second Choice", "Third Choice", "Fourth Choice"],
  "hint": "The hint text",
  "explanation": "The educational and funny explanation",
  "category": "${finalCategory}",
  "difficulty": "${difficulty}",
  "acceptableAnswers": ["lowercase_alternative_1", "lowercase_alternative_2", "official concise answer"]
}
`;

    try {
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          systemInstruction: `You are Riddle Master Nigeria, a professional educational game server.
You generate highly accurate multiple-choice trivia and riddles based EXACTLY on the requested category:
- If category is "Pop Culture", you MUST ONLY generate questions about Nollywood and Afrobeat/Afropop music (renowned Nigerian musicians, movies, directors, actors, songs). Absolutely NO general culture, geography, academic tests, or proverbs. Keep it 100% focused on movies/music/entertainment.
- If category is "Nigerian Proverbs", you MUST ONLY generate traditional Nigerian Proverbs and proverb-completion puzzles.
- If category is "School Knowledge", you MUST ONLY generate academic questions styled after JAMB exam papers (comprehension, verbal aptitude, math sequence, logic).
- If category is "Nigerian Culture", you MUST ONLY generate questions about traditional customs, food, apparel, and ethnic heritage of Nigerian peoples.
- If category is "Nigerian Geography", you MUST ONLY generate questions about Lagos (Eko) chronicles, transit, yellow buses, landmarks, and geographies.
Ensure any response you return perfectly conforms to the requested category's rules and has NO unrelated content whatsoever. Output MUST be valid JSON matching the requested schema.`,
          responseMimeType: "application/json"
        }
      });

      const responseText = response.text?.trim() || "";
      if (!responseText) {
        throw new Error("Empty response from Gemini API");
      }

      // Parse JSON
      const riddle: Riddle = JSON.parse(responseText);
      
      // Post-process to ensure options is present and contains 4 items
      if (!riddle.options || !Array.isArray(riddle.options) || riddle.options.length < 4) {
        riddle.options = [riddle.correctAnswer, "Option B", "Option C", "Option D"];
        // Shuffle so correct answer isn't always first
        riddle.options.sort(() => Math.random() - 0.5);
      }
      
      return res.json({ riddle, mode: "ai" });
    } catch (parseErr) {
      console.error("Gemini output parsing or call error, sending a high quality fallback:", parseErr);
      const poolWithCategory = category
        ? FALLBACK_RIDDLES.filter(r => r.category.toLowerCase().includes(category.toLowerCase()))
        : FALLBACK_RIDDLES;
      const poolSource = poolWithCategory.length > 0 ? poolWithCategory : FALLBACK_RIDDLES;
      const match = poolSource[Math.floor(Math.random() * poolSource.length)];
      return res.json({ riddle: match, mode: "offline_fallback" });
    }
  } catch (err: any) {
    console.error("Riddle Gen endpoint error:", err);
    res.status(500).json({ error: "Failed to generate riddle", message: err.message });
  }
});

// API: Intelligently evaluate close answers
app.post("/api/check-answer", async (req, res) => {
  try {
    const { question, correctAnswer, userAnswer, acceptableAnswers = [], category = "" } = req.body;

    // Simple direct matching check on client/server so we avoid AI call if they got it 100% right
    const cleanUser = String(userAnswer).trim().toLowerCase().replace(/[.,'\"?!\-]/g, "");
    const cleanCorrect = String(correctAnswer).trim().toLowerCase().replace(/[.,'\"?!\-]/g, "");

    const isMatch =
      cleanUser === cleanCorrect ||
      acceptableAnswers.some(
        (ans: string) => cleanUser === String(ans).trim().toLowerCase().replace(/[.,'\"?!\-]/g, "")
      );

    if (isMatch) {
      return res.json({
        correct: true,
        evaluation: "Spot on! That is exactly correct. Fantastic thinking!",
        mode: "exact"
      });
    }

    const ai = getAI();
    // If no AI, we must rely solely on the exact comparison
    if (!ai) {
      return res.json({
        correct: false,
        evaluation: `Not quite! The correct answer is or contains "${correctAnswer}".`,
        mode: "exact_offline"
      });
    }

    // Call Gemini for fuzzy grading
    const prompt = `You are a warm, intelligent, and encouraging Nigerian school teacher and riddle master.
A student was asked this riddle:
"Question: ${question}"
Correct answer expected: "${correctAnswer}"
Alternate acceptable terms: ${JSON.stringify(acceptableAnswers)}
Category: "${category}"

The student typed the following answer:
"${userAnswer}"

Your task is to judge if this answer is correct or close enough:
- Ignore minor spelling mistakes or typos.
- Accept alternate phrasing that means exactly the same thing.
- Accept common Nigerian English/Pidgin equivalents, spellings, or phonetic expressions.
- For example, if correct answer is "Phone battery" and user says "battery" or "charger charge phone", consider it correct.
- If the answer is totally wrong, evaluate as correct: false.
- Deliver a constructive feedback sentence (evaluation) that is warm, encouraging, and teaches them what they got right, or why it was wrong. Keep the feedback friendly, under 30 words!

Output must be in VALID RAW JSON format only with no markdown wrapping.
Schema:
{
  "correct": true or false,
  "evaluation": "Constructive encourage feedback message under 30 words"
}
`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json"
      }
    });

    const responseText = response.text?.trim() || "{}";
    const result = JSON.parse(responseText);

    return res.json({
      correct: result.correct ?? false,
      evaluation: result.evaluation ?? `Not quite! The correct answer is "${correctAnswer}".`,
      mode: "ai_fuzzy"
    });
  } catch (err: any) {
    console.error("Check answer API error:", err);
    res.status(500).json({ error: "Failed to verify answer.", message: err.message });
  }
});

// Setup Vite & static serving
async function setupVite() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Riddle Master Nigeria server running on http://0.0.0.0:${PORT}`);
  });
}

setupVite();
