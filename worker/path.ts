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
  unit(11, "Time and days", "You are arranging a visit with the student. Settle on a day and a time.", [
    ["Quelle heure est-il ?", "What time is it?"],
    ["Il est midi.", "It's noon"],
    ["Aujourd'hui.", "Today"],
    ["Demain.", "Tomorrow"],
    ["Hier.", "Yesterday"],
    ["À demain !", "See you tomorrow"],
  ]),
  unit(12, "Go shopping", "You work in a clothes shop. Help the student find something, try it on and pay.", [
    ["Je regarde, merci.", "I'm just looking, thanks"],
    ["Je cherche une veste.", "I'm looking for a jacket"],
    ["Je peux essayer ?", "Can I try it on?"],
    ["C'est trop cher.", "It's too expensive"],
    ["Je prends ça.", "I'll take this"],
    ["Vous prenez la carte ?", "Do you take cards?"],
  ]),
  unit(13, "Eat at a restaurant", "You are the waiter in a restaurant. Seat them, suggest a dish and ask if they enjoyed it.", [
    ["Une table pour deux.", "A table for two", ["une table pour 2"]],
    ["La carte, s'il vous plaît.", "The menu, please"],
    ["Qu'est-ce que vous recommandez ?", "What do you recommend?"],
    ["Je suis allergique aux noix.", "I'm allergic to nuts"],
    ["C'était délicieux.", "It was delicious"],
  ]),
  unit(14, "When something goes wrong", "You are a helpful passer-by, then a pharmacist. Find out what is wrong and help.", [
    ["J'ai besoin d'aide.", "I need help"],
    ["Je suis malade.", "I'm ill"],
    ["J'ai mal à la tête.", "I have a headache"],
    ["Où est la pharmacie ?", "Where is the pharmacy?"],
    ["J'ai perdu mon passeport.", "I've lost my passport"],
  ]),
  unit(15, "Family and home", "You are showing each other family photos. Ask who is who.", [
    ["C'est ma famille.", "This is my family"],
    ["J'ai un frère.", "I have a brother"],
    ["J'ai une sœur.", "I have a sister"],
    ["J'ai un chat.", "I have a cat"],
    ["Vous avez des enfants ?", "Do you have children?"],
  ]),
  unit(16, "My day", "You are a curious friend asking what a normal day looks like for the student.", [
    ["Je me lève à sept heures.", "I get up at seven", ["je me lève à 7 heures", "je me lève à 7h"]],
    ["Je travaille beaucoup.", "I work a lot"],
    ["Je mange à midi.", "I eat at noon"],
    ["Le soir, je lis.", "In the evening, I read"],
    ["Je me couche tard.", "I go to bed late"],
  ]),
  unit(17, "Talk about the past", "It is Monday morning. Ask the student about their weekend.", [
    ["J'ai vu un film.", "I saw a film"],
    ["J'ai mangé une pizza.", "I ate a pizza"],
    ["J'ai visité Paris.", "I visited Paris"],
    ["C'était super.", "It was great"],
    ["Et vous, ça va ?", "And you, how are you?"],
  ]),
  unit(18, "Make plans", "You are inviting the student out this evening. Agree on what to do and when.", [
    ["On va au cinéma ?", "Shall we go to the cinema?"],
    ["Avec plaisir !", "With pleasure"],
    ["Je ne peux pas.", "I can't"],
    ["Ce soir ?", "This evening?"],
    ["Je vais cuisiner.", "I'm going to cook"],
  ]),
  unit(19, "Films and series", "You are choosing something to watch together, then talking about it afterwards.", [
    ["Je regarde une série.", "I'm watching a series"],
    ["C'est en français ?", "Is it in French?"],
    ["Avec des sous-titres.", "With subtitles"],
    ["C'était drôle.", "It was funny"],
    ["Je n'ai pas compris.", "I didn't understand"],
  ]),
  unit(20, "Say what you think", "You are friends debating small things: city or country, coffee or tea. Disagree nicely.", [
    ["Je pense que oui.", "I think so"],
    ["Ça dépend.", "It depends"],
    ["Vous avez raison.", "You're right"],
    ["Je ne suis pas d'accord.", "I don't agree"],
    ["À mon avis…", "In my opinion…"],
  ]),
];

export const PHRASES = PATH.flatMap((u) => u.phrases);
