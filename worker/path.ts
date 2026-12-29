export interface Phrase {
  id: string;
  french: string;
  english: string;
  /** Other ways it may be written down when heard, such as digits. */
  also?: string[];
}
export interface Unit { title: string; phrases: Phrase[]; practice: string }

const unit = (n: number, title: string, practice: string, phrases: [string, string, string[]?][]): Unit => ({
  title, practice,
  // Progress is saved under these ids, so add new phrases at the end of a unit.
  phrases: phrases.map(([french, english, also], i) => ({ id: `${n}.${i + 1}`, french, english, also })),
});

/** The path from zero. Phrases avoid endings that depend on the student's gender. */
export const PATH: Unit[] = [
  unit(1, "First words", "You are a shopkeeper. The student comes in, greets you, takes something, thanks you and leaves.", [
    ["Bonjour !", "Hello (daytime)"],
    ["Merci !", "Thank you"],
    ["S'il vous plaît.", "Please"],
    ["Au revoir !", "Goodbye"],
    ["Bonsoir !", "Good evening"],
  ]),
  unit(2, "Introduce yourself", "You are a friendly neighbour meeting the student for the first time. Swap names.", [
    ["Je m'appelle…", "My name is… (they add their own name)"],
    ["Et vous ?", "And you?"],
    ["Enchanté !", "Nice to meet you", ["enchantée"]],
    ["Comment vous appelez-vous ?", "What is your name?"],
    ["Je parle anglais.", "I speak English"],
  ]),
  unit(3, "How are you?", "You bump into the student in the street. Ask how they are, then say goodbye.", [
    ["Ça va ?", "How's it going?"],
    ["Très bien, merci.", "Very well, thanks"],
    ["Pas mal.", "Not bad"],
    ["Comment allez-vous ?", "How are you? (polite)"],
    ["Bonne journée !", "Have a nice day"],
  ]),
  unit(4, "Get help when you are lost for words", "You are a stranger who speaks a little too fast. The student has to slow you down.", [
    ["Oui.", "Yes"],
    ["Non.", "No"],
    ["Je ne comprends pas.", "I don't understand"],
    ["Plus lentement, s'il vous plaît.", "More slowly, please", ["plus lentement"]],
    ["Vous pouvez répéter ?", "Can you repeat that?"],
    ["Je ne sais pas.", "I don't know"],
  ]),
  unit(5, "Numbers and prices", "You run a market stall. The student asks the price of things. Prices are 1 to 10 euros.", [
    ["Un, deux, trois.", "One, two, three", ["1 2 3"]],
    ["Quatre, cinq, six.", "Four, five, six", ["4 5 6"]],
    ["Sept, huit, neuf, dix.", "Seven, eight, nine, ten", ["7 8 9 10"]],
    ["C'est combien ?", "How much is it?"],
    ["Dix euros.", "Ten euros", ["10 euros"]],
  ]),
  unit(6, "Order at a café", "You are the waiter. Greet them, take the order, offer something to eat, then bring the bill.", [
    ["Je voudrais un café.", "I would like a coffee"],
    ["Un croissant, s'il vous plaît.", "A croissant, please"],
    ["Une carafe d'eau.", "A jug of tap water"],
    ["C'est tout.", "That's all"],
    ["L'addition, s'il vous plaît.", "The bill, please"],
  ]),
  unit(7, "Find your way", "You are a passer-by. The student asks the way to the station, then to the toilets.", [
    ["Où est la gare ?", "Where is the station?"],
    ["Où sont les toilettes ?", "Where are the toilets?"],
    ["À gauche.", "On the left"],
    ["À droite.", "On the right"],
    ["Tout droit.", "Straight ahead"],
    ["C'est loin ?", "Is it far?"],
  ]),
  unit(8, "Trains and hotels", "First you sell train tickets, then you are a hotel receptionist.", [
    ["Un billet pour Paris.", "A ticket to Paris"],
    ["À quelle heure ?", "At what time?"],
    ["Quel quai ?", "Which platform?"],
    ["J'ai une réservation.", "I have a reservation"],
    ["Pour deux nuits.", "For two nights", ["pour 2 nuits"]],
  ]),
  unit(9, "What you like", "You are a new friend finding out what the student likes: music, films and food.", [
    ["J'aime la musique.", "I like music"],
    ["Je n'aime pas le café.", "I don't like coffee"],
    ["J'adore le cinéma.", "I love films"],
    ["Qu'est-ce que vous aimez ?", "What do you like?"],
    ["C'est très bon.", "It's very good (food)"],
  ]),
  unit(10, "Small talk", "You sit next to the student on a train. Chat about where you are from and why they are here.", [
    ["Vous êtes d'ici ?", "Are you from here?"],
    ["J'habite à…", "I live in… (they add their own town)"],
    ["Je suis en vacances.", "I'm on holiday"],
    ["J'apprends le français.", "I'm learning French"],
    ["Il fait beau.", "The weather is nice"],
    ["Bon voyage !", "Have a good trip"],
  ]),
];

export const PHRASES = PATH.flatMap((u) => u.phrases);
