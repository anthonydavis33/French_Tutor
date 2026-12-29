/**
 * Turns French and English text into the sounds that matter for lip-reading. Sounds that look the same share a letter:
 *   p = p b m    f = f v    s = s z    S = sh, ch, French j    t = t d n l    k = k g h, French r    r = English r
 *   T = th    w = w, and the u in "huit"    j = y in "yes"
 *   a    e = é    E = è    i    y = French u    u = ou    o = ô    O = open o    2 = eu, and e in "le"    @ = English "uh"
 *   A = an, en    5 = in, un    0 = on (the nasal vowels)
 */
export type Language = "fr" | "en";
export interface Word { text: string; language: Language; sounds: string; /** The mark after this word, if it makes a pause likely. */ mark?: string }

type Rules = [RegExp, string][];
/** V is any vowel letter, C any consonant. Every rule applies at the current letter, and the first match wins. */
const rules = (list: [string, string][]): Rules => list.map(([pattern, sounds]) =>
  [new RegExp(`(?:${pattern.replaceAll("V", "[aàâeéèêëiîïoôuùûüyœ]").replaceAll("C", "[bcçdfghjklmnpqrstvwxz]")})`, "y"), sounds]);

const FRENCH = rules([
  ["tion", "sj0"], ["eaux?", "o"], ["aux?", "o"],
  ["(?:ueil|œil|oeil|euil)(?:le)?", "2j"], ["ouill?", "uj"], ["aill?", "aj"], ["eill?", "Ej"], ["ill(?=V)", "ij"],
  ["œu|oeu|œ|eu|eû", "2"], ["oin(?!V)", "w5"], ["oy(?=V)", "waj"], ["o[iîy]", "wa"], ["ou(?=[aeiéèê])", "w"], ["o[uùû]", "u"],
  ["ien(?!n|V)", "j5"], ["(?:ain|ein|aim|in|im|yn|ym)(?!V|[nm])", "5"], ["(?:un|um)(?!V|[nm])", "5"],
  ["(?:an|am|en|em)(?!V|[nm])", "A"], ["(?:on|om)(?!V|[nm])", "0"],
  ["e[rz]$", "e"], ["ées?$", "e"], ["é", "e"], ["ai|aî|ay|ei|[èêë]", "E"], ["es?$", ""], ["e(?=CC|x|C$)", "E"], ["e", "2"],
  ["[iy](?=V)(?!es?$)", "j"], ["[iîïy]", "i"], ["u(?=[iaeéè])(?!es?$)", "w"], ["[uùûü]", "y"], ["ô|o(?=t?s?$|se)", "o"], ["o", "O"], ["[aàâ]", "a"],
  ["ch|j|ge(?=[aou])|g(?=[eiéèêy])", "S"], ["ph", "f"], ["gn", "tj"], ["gu(?=[eiéèêy])|qu|g+|q|k", "k"], ["h", ""],
  ["ç|sc(?=[eiéèy])|c(?=[eiéèêy])", "s"], ["ct$", "kt"], ["c+", "k"], ["[sxtdpzg]+$", ""],
  ["x", "ks"], ["[sz]+", "s"], ["th|[tdnl]+", "t"], ["[pbm]+", "p"], ["[fvw]+", "f"], ["r+", "k"],
]);
const ENGLISH = rules([
  ["[ts]ion|cian", "S@t"], ["igh", "ai"], ["eigh|a[iy]|ey(?=.)", "ei"], ["ough", "O"], ["ould", "ut"], ["ee|ea|ie(?=C)", "i"], ["oo|ou(?=ps?$)|ue$|ui(?=[ct])", "u"],
  ["oa", "ou"], ["o[wu]", "au"], ["o[iy]", "Oi"], ["aw|au|al(?=[kl])", "O"], ["ew", "ju"], ["ar", "ar"], ["or", "Or"], ["[eiu]r|or$", "r"],
  ["a(?=Ce[sd]?$)", "ei"], ["i(?=Ce[sd]?$)", "ai"], ["o(?=Ce[sd]?$)", "ou"], ["u(?=C[aeiou])|u$", "u"], ["(?<=[td])ed$", "@t"], ["ed$", "t"],
  ["le$", "@t"], ["es?$", ""], ["y$", "i"], ["y", "j"], ["a", "a"], ["e", "E"], ["i", "e"], ["o", "O"], ["u", "@"],
  ["sch", "sk"], ["t?ch|sh|j|dge|g(?=[eiy])", "S"], ["th", "T"], ["ph", "f"], ["wh|w", "w"], ["qu", "kw"], ["wr|r+", "r"], ["c(?=[eiy])", "s"], ["h", "k"],
  ["ng(?!V)|ck|n?k|[cg]+", "k"], ["x", "ks"], ["[sz]+", "s"], ["[tdnl]+", "t"], ["[pbm]+", "p"], ["[fv]+", "f"],
]);

const list = (text: string) => new Map(text.trim().split(/\s+/).map((entry) => entry.split("=") as [string, string]));
/** Common words that break the rules. An entry also marks its word as belonging to that language. */
const FRENCH_WORDS = list(`
  est=E et=e les=te des=te mes=pe tes=te ses=se ces=se le=t2 de=t2 je=S2 me=p2 te=t2 se=s2 ne=t2 ce=s2 que=k2 la=ta à=a y=i ou=u où=u
  un=5 une=yt deux=t2 trois=tkwa quatre=katk cinq=s5k six=sis sept=sEt huit=wit neuf=t2f dix=tis onze=0s douze=tus vingt=f5 cent=sA
  monsieur=p2sj2 madame=patap messieurs=pesj2 femme=fap fils=fis oui=wi non=t0 plus=pty tu=ty vous=fu nous=tu il=it elle=Et ils=it elles=Et
  bien=pj5 très=tkE merci=pEksi bonjour=p0Suk bonsoir=p0swak salut=saty revoir=k2fwak voudrais=futkE plaît=ptE beaucoup=poku client=ktijA
  ville=fit mille=pit mer=pEk hiver=ifEk cher=SEk hier=jEk eu=y ai=e août=ut pays=pei avec=afEk pour=puk dans=tA sur=syk mais=pE
  pas=pa ça=sa va=fa quoi=kwa qui=ki comment=kOpA moi=pwa toi=twa au=o aux=o du=ty en=A pouvez=pufe encore=Akok euros=2ko
  nom=t0 suis=swi avez=afe avoir=afwak être=Etk c'est=sE sommes=sOp sont=s0 ont=0 peu=p2 mon=p0 ton=t0 son=s0 ma=pa on=0 voyage=fwajaS croissant=kkwasA baguette=pakEt café=kafe`);
const ENGLISH_WORDS = list(`
  the=T@ a=@ an=at and=at to=tu you=ju your=jOr is=es are=ar was=w@s were=wr we=wi he=ki she=Si be=pi my=pai i=ai i'm=aip it=et it's=ets
  do=tu does=t@s don't=tout of=@f off=Of one=w@t two=tu three=Tri four=fOr who=ku what=w@t why=wai when=wEt where=wEr which=weS have=kaf has=kas
  some=s@p come=k@p say=sei says=sEs said=sEt again=@kEt great=kreit good=kut now=tau how=kau know=tou no=tou so=sou go=kou they=Tei
  there=TEr their=TEr this=Tes that=Tat these=Tis those=Tous them=TEp then=TEt very=fEri word=wrt words=wrts french=frEtS english=ektiS
  coffee=kOfi almost=Otpoust today=tutei order=Ortr try=trai means=pits meaning=pitek repeat=ripit please=ptis perfect=prfekt listen=test
  welcome=wEtk@p back=pak ready=rEti let's=tEts let=tEt like=taik would=wut could=kut should=Sut can=kat with=weT in=et on=Ot at=at as=as for=fOr
  from=fr@p but=p@t not=tOt or=Or if=ef just=S@st next=tEkst first=frst more=pOr mister=pestr hello=kEtou goodbye=kutpai thank=Tak thanks=Taks
  well=wEt done=t@t nice=tais time=taip right=rait left=tEft here=kir ask=ask answer=atsr because=pikOs masculine=paskj@tet feminine=fEp@tet
  people=pip@t morning=pOrtek evening=iftek night=tait day=tei hear=kir sound=sautt sounds=sautts phrase=freis sentence=sEtt@ts lesson=tEs@t
  excellent=Eks@t@tt wonderful=w@ttrf@t remember=ripEppr practice=praktes use=jus up=@p about=@paut me=pi out=aut need=tit want=wOt called=kOtt
  close=ktous when=wEt also=Otsou too=tu her=kr his=kes him=kep friend=frEtt speak=spik learn=trt review=rifju question=kwEsS@t
  group=krup soup=sup student=stutEt students=stutEts through=Tru move=puf lose=tus whose=kus shoe=Su shoes=Sus beautiful=pjutef@t put=put full=fut pull=put push=puS sugar=Sukr sure=Sur usually=juSu@ti
  few=fju minute=petet minutes=petets study=st@ti studying=st@tiek`);
/** French words that a lesson often puts inside an English sentence, and whose spelling does not give them away. */
const FRENCH_TOO = new Set(`rue rouge jus jour jours nuit soupe soupes douche bureau bus vin eau lait pain fromage beurre sucre salade poulet poisson pomme pommes
  verre bouteille tasse bleu bleue vert verte jaune noir noire blanc blanche rose gris brun bonne bonnes bon bons petit petite grand grande beau belle nouveau
  nouvelle homme fille livre maison chambre porte voiture train gare metro ticket billet billets route tourne tournez droite droit gauche toujours jamais souvent
  tout toute tous toutes suite sous chez voici alors aussi moins demi demie quart midi minuit matin lundi mardi mercredi jeudi vendredi samedi dimanche demain hier
  janvier mars avril juin juillet septembre octobre novembre tard heure heures semaine mois an ans peux peut veux veut voulez voulons parle parlez parles aime
  aimez adore habite habitez mange mangez bois buvez vais allez allons fait faites faire dire dites parler manger boire aller avons nom prenom rendez douze treize
  quatorze quinze seize trente quarante cinquante soixante journée soirée nuits lentement combien quel quelle quels quelles pourquoi quand vu lu bu voulu pu super musique
  aujourd'hui sel poivre viande legumes fruits gens rien personne ici cinema plage chat chien pluie soleil froid chaud`.split(/\s+/));
/** Real words in both languages. Their neighbours decide. */
const SHARED = new Set(`a as an or on me are plus pour son comment six ton ma pays client voyage bus train ticket route porte rose mars super fruits pain vert an
  brun suite chat tout tasse demi grand petit fait dire sous sale bon personne`.split(/\s+/));

function pronounce(word: string, language: Language): string {
  const known = (language === "fr" ? FRENCH_WORDS : ENGLISH_WORDS).get(word);
  if (known !== undefined) return known;
  if (language === "fr") {
    const elided = /^(jusqu|lorsqu|puisqu|qu|[cdjlmnst])'(.+)$/.exec(word);
    if (elided) return (elided[1] === "c" || elided[1] === "s" ? "s" : pronounce(elided[1], "fr") || "t") + pronounce(elided[2], "fr");
  }
  const letters = word.replace(/[^a-zà-ÿœ]/g, "");
  let sounds = "";
  for (let at = 0; at < letters.length;) {
    let step = 1;
    for (const [pattern, add] of language === "fr" ? FRENCH : ENGLISH) {
      pattern.lastIndex = at;
      const match = pattern.exec(letters);
      if (!match?.[0]) continue;
      sounds += add;
      step = match[0].length;
      break;
    }
    at += step;
  }
  return sounds.replace(/(.)\1+/g, "$1");
}

const SURE = 4;
/** Below zero leans French, above zero English. Neighbouring words decide unless it is sure. */
function lean(word: string): number {
  const [french, english] = [FRENCH_WORDS.has(word) || FRENCH_TOO.has(word), ENGLISH_WORDS.has(word)];
  if (SHARED.has(word)) return french === english ? 0 : french ? -1 : 1;
  if (french !== english) return french ? -SURE : SURE;
  if (/[àâéèêëîïôùûüçœ]/.test(word) || /^(qu|[cdjlmnst])'/.test(word)) return -SURE;
  if (/'(s|t|re|ll|ve|d|m)$|[kw]|th|sh|ing$|ght|ee|oo|ly$/.test(word)) return 1.5;
  if (/eau|eux$|oi|ez$|ais$|ette$|qu|gn|[aeo]nt$|ille|ou[a-z]*r$|'/.test(word)) return -1.5;
  return 0;
}

const NUMBERS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"];

/** `before` is how the text before this one leaned, because a sentence can be cut anywhere. */
export function toWords(text: string, before = 0): Word[] {
  const found = [...text.toLowerCase().replace(/[’`]/g, "'").replace(/\d+/g, (n) => NUMBERS[Number(n)] ?? n)
    .matchAll(/([a-zà-ÿœ]+(?:'[a-zà-ÿœ]+)*'?)([^a-zà-ÿœ]*)/g)];
  const leans = found.map(([, word]) => lean(word));
  return found.map(([, word, after], i) => {
    const total = leans[i] * 3 + (leans[i - 1] ?? before) + (leans[i + 1] ?? 0) + ((leans[i - 2] ?? 0) + (leans[i + 2] ?? 0)) / 2;
    const language = (Math.abs(leans[i]) >= SURE ? leans[i] : total) < 0 ? "fr" : "en";
    return { text: word, language, sounds: pronounce(word, language), mark: /[!?]/.exec(after)?.[0] ?? /[.,:;…—]/.exec(after)?.[0] };
  });
}
