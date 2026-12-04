using System.Collections.Generic;
using System.Linq;
using YGOSharp.OCGWrapper.Enums;

namespace WindBot.Game.AI.Decks
{
    public sealed partial class SenetExecutor
    {
        private const int Destruction = 59400890, Selene = 45819647, Sheep = 50277355,
            WP = 4993187, IP = 65741786, Charmers = 27519978;
        private bool pactLine;
        private int magicianStarter;
        private bool ChaosOpening { get { return magicianStarter == Kuriboh || magicianStarter == ChaosKnight; } }
        private bool SphinxViaWitch { get { return magicianStarter == Illusion || magicianStarter == Rod || magicianStarter == Curtain; } }
        private bool lateSouls;
        private bool reserveEye;
        private bool journeyToNefertari;

        private bool burialDrawResolved;
        private int charmersMaterial;
        private static readonly int[] CharmersPartners = { Silvia, Dragoon, Sphinx, Witch, Souls };
        private ClientCard spentDragoon;
        private ClientCard[] littleKnightMaterials;

        private void RegisterPactLine()
        {
            // Keep the Curtain body available while Chaos Knight places Two Hearts.
            AddExecutor(ExecutorType.Activate, ChaosKnight, () => Card.Location == CardLocation.Hand &&
                Bot.HasInMonstersZone(DarkMagician) && Bot.HasInGraveyard(Curtain) &&
                !Bot.HasInSpellZone(Hearts) && Bot.GetCardCountInDeck(Hearts) > 0 &&
                !ReserveZennahMaterial() && StartMagicianLine());
            AddExecutor(ExecutorType.SpSummon, Destruction, SummonDestruction);
            AddExecutor(ExecutorType.Activate, Destruction, () => !Card.IsDisabled());
            AddExecutor(ExecutorType.SpSummon, ContractWitch, () => pactLine &&
                (magicianStarter == Curtain ? LinkPair(Destruction, Souls) :
                 (magicianStarter == Journey || ChaosOpening) ? LinkPair(DarkMagician, Rod) :
                 magicianStarter != 0 ? LinkPair(Destruction, Rod) : LinkPair(Destruction, DarkMagician)));
            // Take Two Hearts out of the deck before the optional Souls draw whenever possible.
            AddExecutor(ExecutorType.Activate, Kuriboh, CanPlaceHeartsBeforeDrawing);
            AddExecutor(ExecutorType.Activate, ChaosKnight, CanPlaceHeartsBeforeDrawing);
            AddExecutor(ExecutorType.Activate, Souls, DrawWithSpareSpells);
            AddExecutor(ExecutorType.SpSummon, Selene, () => pactLine &&
                (!SphinxViaWitch || Bot.HasInMonstersZone(Sphinx)) &&
                (magicianStarter == Curtain ? LinkPair(ContractWitch, SkullKnight) : LinkPair(ContractWitch, Souls)));
            AddExecutor(ExecutorType.Activate, Selene, () => !Card.IsDisabled() &&
                (ActivateDescription == Util.GetStringId(Selene, 0) || Bot.HasInGraveyard(Witch)));
            AddExecutor(ExecutorType.SpSummon, Zennah, SummonRitualLink);
            AddExecutor(ExecutorType.SpSummon, Sheep, () => pactLine &&
                (lateSouls ? LinkPair(Zennah, MuRcielago) :
                 magicianStarter != 0 ? LinkPair(Selene, MuRcielago) || LinkPair(Zennah, MuRcielago) :
                LinkPair(Selene, Witch) || Bot.HasInMonstersZone(Sphinx) && LinkPair(Zennah, Witch)));
            AddExecutor(ExecutorType.Activate, Sheep, () => !Card.IsDisabled());
            AddExecutor(ExecutorType.SpSummon, WP, () => pactLine && (!lateSouls || Bot.HasInMonstersZone(Silvia) && !Bot.HasInGraveyard(Wanted)) && LinkPair(Sheep, Souls));
            AddExecutor(ExecutorType.SpSummon, IP, SummonMasquerena);
            AddExecutor(ExecutorType.Activate, WP, UseMasqueradeBall);
            AddExecutor(ExecutorType.Activate, IP, UseMasquerena);
            AddExecutor(ExecutorType.Activate, Charmers, ReviveWithCharmers);
        }

        private ClientCard SpentSearchSpell()
        {
            return Bot.Hand.FirstOrDefault(c => c.IsCode(Pact, Curtain) && Bot.HasInGraveyard(c.Id));
        }

        private ClientCard SpareEyeTribute()
        {
            return Bot.Hand.FirstOrDefault(c => c.IsCode(Outlaw, Witch));
        }

        private bool SummonMasquerena()
        {
            if (!pactLine || !Bot.HasInMonstersZone(WP)) return false;
            if (reserveEye) return LinkPair(ChaosMagician, Archfiend);
            if (lateSouls) return Bot.GetMonsters().Any(c => c.IsCode(Sphinx) && c.EquipCards.Count == 0) &&
                LinkPair(Sphinx, Archfiend);
            return ChaosOpening && (LinkPair(Destruction, Archfiend) || Bot.HasInMonstersZone(Silvia) && LinkPair(Destruction, Witch)) ||
                magicianStarter != 0 && LinkPair(ChaosMagician, Archfiend) || LinkPair(ChaosMagician, MuRcielago) ||
                LinkPair(Archfiend, MuRcielago) || LinkPair(Sphinx, MuRcielago);
        }

        private bool SummonDestruction()
        {
            if (!pactLine) return false;
            var targets = new List<int> { SkullKnight };
            if (ChaosOpening) targets.Add(ChaosMagician);
            targets.Add(CosmoQueen);
            if (magicianStarter != 0) targets.Add(DarkMagician);
            var material = targets.SelectMany(id => Bot.GetMonsters().Where(c => c.Id == id && c.IsFaceup())).FirstOrDefault();
            if (material == null) return false;
            AI.SelectCard(material);
            return true;
        }

        private bool SummonRitualLink()
        {
            if (magicianStarter == Journey || SphinxViaWitch)
            {
                int material = magicianStarter == Journey ? Destruction : Sphinx;
                var materials = new[] { Selene, material, Witch }.Select(id => Bot.GetMonsters().FirstOrDefault(c => c.Id == id)).ToList();
                if (materials.Any(c => c == null)) return false;
                if (SphinxViaWitch)
                {
                    // A drawn Archfiend can trigger from the hand material payment;
                    // the Link Summon cannot send that copy from the deck.
                    var extender = Bot.Hand.FirstOrDefault(c => c.IsCode(Archfiend)) ??
                        Bot.Hand.FirstOrDefault(c => c.HasType(CardType.Effect)) ??
                        Bot.GetMonsters().FirstOrDefault(c => c.IsFaceup() && c.IsCode(ChaosKnight, Archfiend, Destruction, Rod, Souls));
                    if (extender != null) materials[1] = extender;
                }
                AI.SelectMaterials(materials, HintMsg.LinkMaterial);
                return true;
            }
            if (!pactLine || !Bot.HasInMonstersZone(Witch) || !(Bot.HasInGraveyard(Burial) || reserveEye && Bot.HasInSpellZone(Burial)) ||
                Bot.GetCardCountInDeck(Archfiend) == 0 || Bot.GetCardCountInDeck(ChaosMagician) == 0 ||
                (Bot.GetCardCountInDeck(LightDarkRitual) == 0 && !Bot.HasInHand(LightDarkRitual))) return false;
            var selene = Bot.GetMonsters().FirstOrDefault(c => c.IsCode(Selene));
            var sphinx = Bot.GetMonsters().FirstOrDefault(c => c.IsCode(Sphinx));
            var illusion = Bot.Hand.FirstOrDefault(c => c.IsCode(Illusion)) ??
                Bot.Hand.FirstOrDefault(c => lateSouls && c.HasType(CardType.Effect));
            if (selene == null || sphinx == null || illusion == null) return false;
            var fieldMaterial = lateSouls ? Bot.GetMonsters().First(c => c.IsCode(Witch)) : sphinx;
            AI.SelectMaterials(new[] { selene, fieldMaterial, illusion }, HintMsg.LinkMaterial);
            return true;
        }

        private bool UseArchfiend()
        {
            if (lateSouls && ActivateDescription == Util.GetStringId(Archfiend, 0))
            {
                if (Card.Location != CardLocation.Grave || !reserveEye && !Bot.HasInGraveyard(Driver) ||
                    !Bot.HasInMonstersZone(Silvia)) return false;
                AI.SelectCard(LightDarkRitual);
                AI.SelectNextCard(reserveEye ? CosmoQueen : Driver);
                if (reserveEye) AI.SelectThirdCard(SkullKnight, ContractWitch, Selene, Zennah);
                else AI.SelectThirdCard(CosmoQueen);
                return true;
            }
            if ((SphinxViaWitch || magicianStarter == Journey) && Card.Location == CardLocation.Grave &&
                ActivateDescription == Util.GetStringId(Archfiend, 0) && !Bot.HasInMonstersZone(WP)) return false;
            if (ChaosOpening && ActivateDescription == Util.GetStringId(Archfiend, 0))
            {
                if (!Bot.HasInMonstersZone(WP)) return false;
                // Kuriboh keeps Two Hearts live. Return its banished Ritual Monster for next turn's search.
                if (magicianStarter == Kuriboh && Bot.HasInSpellZone(Hearts, true, true) &&
                    Bot.Banished.Any(c => c.IsFaceup() && c.IsCode(ChaosMagician)))
                    AI.SelectCard(ChaosMagician);
                else AI.SelectCard(LightDarkRitual);
                AI.SelectNextCard(Rod);
                AI.SelectThirdCard(magicianStarter);
                return true;
            }
            if (ActivateDescription != Util.GetStringId(Archfiend, 0)) return true;
            if (!pactLine || !Bot.HasInMonstersZone(Zennah)) return RecycleForArchfiend();
            if (!Bot.HasInMonstersZone(ChaosMagician)) return false;
            if (magicianStarter != 0 && Card.Location == CardLocation.Hand && Bot.HasInSpellZone(Deception)) return false;
            // The three targets are picked separately. The Ritual Spell satisfies the name requirement.
            AI.SelectCard(LightDarkRitual);
            AI.SelectNextCard(magicianStarter == Journey ? SkullKnight : Driver);
            AI.SelectThirdCard(magicianStarter != 0 ? Curtain : CosmoQueen);
            return true;
        }

        private bool RecycleForArchfiend()
        {
            // The three cards are targets chosen on activation. Opposing grave resources are legal too.
            bool needRitual = Bot.HasInHand(ChaosMagician) && !Bot.HasInHand(LightDarkRitual) &&
                Bot.GetCardCountInDeck(LightDarkRitual) == 0 && Bot.HasInExtra(Zennah);
            var ours = Bot.Graveyard.Concat(Bot.Banished.Where(c => c.IsFaceup())).Where(c => c != Card &&
                !(c.Location == CardLocation.Grave && (c.IsCode(Sphinx) && Bot.HasInExtra(Sheep) ||
                    c.IsCode(Burial) && !Bot.HasInSpellZone(Burial) ||
                    c.IsCode(Destruction, DarkMagician) && (Bot.HasInExtra(Dragoon) || Bot.HasInExtra(Buster)) ||
                    c.IsCode(LightDarkRitual) && needRitual ||
                    c.IsCode(Souls) && Bot.HasInExtra(Sheep) ||
                    c.IsCode(Silvia, Dragoon, WP) && Bot.HasInExtra(Charmers))));
            var available = Enemy.Graveyard.Concat(ours.OrderByDescending(c => c.Location == CardLocation.Removed))
                .ToList();
            var listed = available.FirstOrDefault(c => c.IsCode(LightDarkRitual, Kuriboh, ChaosKnight, ChaosMagician, Hearts, Archfiend));
            if (listed == null || available.Count < 3) return false;
            var other = available.Where(c => c != listed).Take(2).ToList();
            AI.SelectCard(listed);
            AI.SelectNextCard(other[0]);
            AI.SelectThirdCard(other[1]);
            return true;
        }

        private bool LinkPair(int firstId, int secondId)
        {
            var field = Bot.GetMonsters();
            var first = field.FirstOrDefault(c => c.Id == firstId && c.IsFaceup());
            var second = field.FirstOrDefault(c => c != first && c.IsCode(secondId) && c.IsFaceup());
            if (first == null || second == null) return false;
            AI.SelectMaterials(new[] { first, second }, HintMsg.LinkMaterial);
            return true;
        }

        private bool CanPlaceHeartsBeforeDrawing()
        {
            return lateSouls && Card.Location == CardLocation.Hand && !Bot.HasInSpellZone(Hearts) &&
                Bot.GetCardCountInDeck(Hearts) > 0;
        }

        private ClientCard SphinxEquip()
        {
            return Bot.GetSpells().FirstOrDefault(c => c.IsFaceup() && c.EquipTarget != null &&
                c.EquipTarget.Controller == 0 && c.EquipTarget.IsCode(Sphinx));
        }

        private bool ReserveZennahMaterial()
        {
            return SphinxViaWitch && Card.Location == CardLocation.Hand && Bot.HasInExtra(Zennah) &&
                Bot.HasInMonstersZone(Sphinx) && Bot.Hand.Count(c => c.HasType(CardType.Effect)) == 1;
        }

        private bool CanUseOptionalChaosBody()
        {
            if (lateSouls) return Bot.HasInMonstersZone(IP) && Bot.HasInMonstersZone(Sphinx) && Bot.HasInSpellZone(Burial);
            return (!SphinxViaWitch && magicianStarter != Journey) || (Bot.HasInMonstersZone(IP) && Bot.HasInMonstersZone(WP));
        }

        private bool DrawWithSpareSpells()
        {
            if (!pactLine || Card.Location != CardLocation.MonsterZone || Card.IsDisabled()) return false;
            if (lateSouls)
            {
                // Complete the Azamina searches and fusions before spending the first ritual's equip.
                if (!Bot.HasInMonstersZone(Sheep) || !Bot.HasInMonstersZone(Silvia)) return false;
                if (reserveEye)
                {
                    var spare = SpentSearchSpell();
                    if (spare == null) return false;
                    AI.SelectCard(spare);
                    return true;
                }
                var equip = SphinxEquip();
                if (equip == null) return false;
                AI.SelectCard(equip);
                return true;
            }
            if (SphinxViaWitch && Bot.HasInMonstersZone(Sphinx) && Bot.HasInSpellZone(Burial))
            {
                var equip = SphinxEquip();
                if (equip != null && Bot.HasInGraveyard(Nefertari))
                    AI.SelectCard(equip);
                else AI.SelectCard(Burial);
                return true;
            }
            if (magicianStarter == ChaosKnight && Bot.HasInSpellZone(Hearts))
            {
                AI.SelectCard(Hearts);
                return true;
            }
            var spent = Bot.Hand.Where(c => c.IsCode(Pact, Curtain) && Bot.HasInGraveyard(c.Id)).Take(2).ToList();
            // Burial has already drawn for Journey. Keep it if a spent spell is in hand.
            if (spent.Count == 0)
            {
                var field = Bot.GetFieldSpellCard();
                if (field == null || !field.IsCode(Burial) || !field.IsFaceup() ||
                    !burialDrawResolved || !Bot.HasInMonstersZone(Sphinx)) return false;
                spent.Add(field);
            }
            AI.SelectCard(spent);
            return true;
        }

        private bool CanFilterWithSheep()
        {
            // The two discards are compulsory with a ritual in an arrow. Filter duplicate
            // cards without putting the only copy of a required combo piece at risk.
            int spare = Bot.Hand.GroupBy(c => c.Id).Sum(g => g.Key == Pact ? g.Count() : g.Count() - 1);
            return spare >= 2;
        }

        private bool UseMasqueradeBall()
        {
            if (Card.IsDisabled()) return false;
            if (ActivateDescription == Util.GetStringId(WP, 0)) return false; // Registered with the monster negates.
            if (Duel.Player == 0 || Duel.LastChainPlayer == 0) return false;
            if (spentDragoon != null && Bot.HasInExtra(Charmers))
                return MakeCharmers(Card, spentDragoon);
            if (!Bot.HasInExtra(LittleKnight)) return false;
            var target = Enemy.GetMonsters().Where(c => c.IsFaceup() && c.HasType(CardType.Link) &&
                c.HasType(CardType.Effect) && c.LinkCount <= 2).OrderByDescending(c => c.Attack).FirstOrDefault();
            if (target == null) return false;
            return MakeLittleKnight(target);
        }

        private bool UseMasquerena()
        {
            if (Duel.Player == 0 || Card.IsDisabled() || Duel.LastChainPlayer == 0) return false;
            var ball = Bot.GetMonsters().FirstOrDefault(c => c.IsCode(WP));
            if (ball != null && Bot.HasInExtra(Charmers) &&
                (Bot.HasInGraveyard(Silvia) || Duel.ChainTargets.Contains(Card) || Duel.ChainTargets.Contains(ball)))
                return MakeCharmers(ball, Card);
            var threat = Util.GetBestEnemyCard(false, true);
            if (threat == null || threat.HasType(CardType.Normal) && Duel.CurrentChain.Count == 0 &&
                Bot.GetMonsters().Any(c => c.IsFaceup() && c.Attack >= threat.GetDefensePower())) return false;
            var material = Bot.GetMonsters().FirstOrDefault(c => c != Card && c.IsFaceup() &&
                ExpendableLinkBody(c) && c.HasType(CardType.Effect));
            if (material == null || !Bot.HasInExtra(LittleKnight)) return false;
            return MakeLittleKnight(material);
        }

        private bool MakeLittleKnight(ClientCard partner)
        {
            littleKnightMaterials = new[] { partner, Card };
            AI.SelectCard(LittleKnight);
            AI.SelectMaterials(littleKnightMaterials, HintMsg.LinkMaterial);
            return true;
        }

        private bool MakeCharmers(ClientCard ball, ClientCard partner)
        {
            charmersMaterial = partner.IsCode(Dragoon) ? Dragoon : IP;
            AI.SelectCard(Charmers);
            AI.SelectMaterials(new[] { ball, partner }, HintMsg.LinkMaterial);
            return true;
        }

        private bool ReviveWithCharmers()
        {
            if (Card.IsDisabled() || !Bot.HasInGraveyard(WP)) return false;
            var targets = charmersMaterial == Dragoon ? new[] { Dragoon, Silvia } : CharmersPartners;
            int second = targets.FirstOrDefault(id => Bot.HasInGraveyard(id));
            if (second == 0) return false;
            AI.SelectCard(WP, second);
            AI.SelectNextCard(second, WP);
            return true;
        }

        public override int OnSelectPlace(int cardId, int player, CardLocation location, int available)
        {
            if (pactLine && player == 0 && location == CardLocation.MonsterZone)
            {
                if (reserveEye && cardId == WP)
                {
                    // Point the free outside arrow away from Silvia so Archfiend can vacate it for I:P.
                    int zone = Bot.MonsterZone[4] != null ? Zones.z5 : Zones.z6;
                    if ((available & zone) != 0) return available & zone;
                }
                if (reserveEye && cardId == Archfiend && Bot.HasInMonstersZone(WP))
                {
                    int zones = Bot.GetMonsters().First(c => c.IsCode(WP)).GetLinkedZones() & available;
                    if (zones != 0) return zones;
                }
                // Both extra monster zones point to the center through Cross-Sheep.
                if ((SphinxViaWitch || magicianStarter == Journey) && Bot.HasInMonstersZone(Zennah))
                {
                    if (cardId == ChaosMagician) return available & Zones.z2;
                    if (cardId == Dragoon) return available & (Zones.z1 | Zones.z3);
                }
                if (lateSouls && (cardId == Dragoon || cardId == ChaosMagician))
                    return available & (Zones.z1 | Zones.z3);
                if (lateSouls && cardId == Silvia && Bot.HasInMonstersZone(Sheep))
                    return available & Bot.GetMonsters().First(c => c.IsCode(Sheep)).GetLinkedZones();
                // Leave both future Cross-Sheep arrows free for the second Sphinx and Mu Rcielago.
                if (cardId == Witch && Bot.HasInMonstersZone(Selene) && Bot.HasInGraveyard(Burial))
                    return available & (Zones.z1 | Zones.z3);
                if (Bot.HasInMonstersZone(Zennah))
                {
                    if (cardId == ChaosMagician) return available & (Bot.MonsterZone[5] != null ? Zones.z4 : Zones.z0);
                    if (cardId == Archfiend) return available & (Zones.z1 | Zones.z3);
                    if (cardId == Sphinx) return available & Zones.z2;
                }
                if (magicianStarter != 0 && cardId == Silvia && Bot.HasInMonstersZone(Sheep))
                    return available & Bot.GetMonsters().First(c => c.IsCode(Sheep)).GetLinkedZones();
                if (cardId == Sphinx)
                {
                    if (magicianStarter == 0 && (SpentSearchSpell() == null || SpareEyeTribute() != null))
                        return available & Zones.z2;
                    return available & (CanFilterWithSheep() ? Zones.z2 : Zones.z1 | Zones.z3);
                }
                if (cardId == Zennah || cardId == ContractWitch || cardId == Selene || cardId == Sheep || cardId == WP)
                    return available & Zones.ExtraMonsterZones;
                var sheep = Bot.GetMonsters().FirstOrDefault(c => c.IsCode(Sheep));
                if (sheep != null && (cardId == MuRcielago || cardId == Dragoon || cardId == Buster))
                    return available & sheep.GetLinkedZones();
            }
            return base.OnSelectPlace(cardId, player, location, available);
        }

        private IList<ClientCard> SelectPactCards(IList<ClientCard> cards, int min, int max, int hint, int source)
        {
            int[] ids;
            if (lateSouls && source == Sheep && hint == HintMsg.Discard)
            {
                var priority = cards.OrderByDescending(c => c.IsCode(Archfiend))
                    .ThenBy(c => c.IsCode(Burial, Wanted, Hallowed, Deception) || reserveEye && c.IsCode(Eye))
                    .ThenBy(c => c.IsCode(Kuriboh, ChaosKnight) && Bot.GetCardCountInDeck(Hearts) > 0);
                return priority.Take(min).ToList();
            }
            if (lateSouls && source == ChaosMagician && hint == HintMsg.AddToHand)
                ids = reserveEye && Bot.HasInGraveyard(Destruction) ? new[] { Eye, Burial } : new[] { Burial, Eye };
            else if (lateSouls && source == Hallowed && hint == HintMsg.SpSummon)
                ids = Bot.HasInMonstersZone(Sheep) ? new[] { Silvia } : new[] { MuRcielago };
            else if (source == Journey && hint == HintMsg.Confirm)
            {
                journeyToNefertari = max >= 3 && magicianStarter == Journey && Duel.Turn == 1 && opponentDrawing &&
                    Bot.GetMonsterCount() == 0 && Bot.GetCardCountInDeck(Nefertari) > 0;
                if (journeyToNefertari || min == 2 && Bot.HasInExtra(SkullKnight))
                    return cards.OrderByDescending(c => c.Location == CardLocation.Hand).Take(journeyToNefertari ? 3 : 2).ToList();
                return null;
            }
            else if (journeyToNefertari && source == Journey && hint == HintMsg.SpSummon) ids = new[] { Nefertari };
            else if (source == Sphinx && hint == HintMsg.AddToHand && normalSummonUsed &&
                Bot.HasInGraveyard(Sphinx) && !Bot.HasInHandOrInSpellZone(Burial) && cards.Any(c => c.IsCode(Burial)))
                ids = new[] { Burial };
            else if (journeyToNefertari && source == Sphinx && hint == HintMsg.AddToHand) ids = new[] { Pact, Burial };
            else if (magicianStarter != 0 && source == Destruction && hint == HintMsg.AddToHand)
                ids = magicianStarter == Illusion ? new[] { Souls } : SphinxViaWitch ? new[] { Illusion } : new[] { Rod };
            else if (magicianStarter != 0 && source == Illusion && hint == HintMsg.AddToHand)
                ids = magicianStarter == Illusion ? new[] { Rod } : new[] { Souls };
            else if (magicianStarter != 0 && source == ChaosMagician && hint == HintMsg.AddToHand)
                ids = new[] { Eye };
            else if (magicianStarter != 0 && source == ContractWitch && hint == HintMsg.AddToHand)
                ids = SphinxViaWitch ? new[] { Sphinx } : new[] { Illusion };
            else if (SphinxViaWitch && source == Sphinx && hint == HintMsg.AddToHand)
                ids = magicianStarter == Curtain ? new[] { Nefertari } : new[] { Burial };
            else if (magicianStarter != 0 && source == Illusion && hint == HintMsg.ToDeck)
            {
                // Archfiend can send the Ritual Spell only if its named monster is still searchable.
                bool needsRitualTarget = Bot.HasInExtra(Zennah) && Bot.GetCardCountInDeck(ChaosMagician) == 0 &&
                    Bot.GetCardCountInDeck(LightDarkRitual) > 0 && !Bot.HasInHand(LightDarkRitual) &&
                    !Bot.HasInGraveyard(LightDarkRitual);
                ids = needsRitualTarget ? new[] { ChaosMagician, Illusion } : new[] { Illusion };
            }
            else if (magicianStarter != 0 && source == Hallowed && hint == HintMsg.SpSummon)
                ids = Bot.HasInMonstersZone(WP) || Bot.HasInGraveyard(MuRcielago) || Bot.HasInMonstersZone(Sheep) && !Bot.HasInMonstersZone(Zennah) && (!Bot.HasInMonstersZone(ChaosMagician) || Bot.HasInMonstersZone(Dragoon)) ? new[] { Silvia, MuRcielago } : new[] { MuRcielago, Silvia };
            else if (source == Sphinx && hint == HintMsg.AddToHand)
                ids = Bot.HasInGraveyard(Nefertari) ? new[] { Journey, Burial } : new[] { Nefertari, Burial };
            else if (source == Nefertari && hint == HintMsg.Set)
                ids = Bot.HasInGraveyard(Sphinx) ? new[] { Burial, Journey } : new[] { Burial, Pact };
            else if (source == Burial && hint == HintMsg.ToGrave) ids = new[] { Driver, CosmoQueen };
            else if (source == Burial && hint == HintMsg.Equip) ids = new[] { Driver, DarkMagician };
            else if (source == Journey && hint == HintMsg.SpSummon) ids = new[] { SkullKnight, CosmoQueen, DarkMagician };
            else if (source == Destruction && hint == HintMsg.AddToHand) ids = new[] { Curtain, Eye };
            else if (source == ContractWitch && hint == HintMsg.AddToHand) ids = new[] { Illusion, ChaosMagician };
            else if (source == Illusion && hint == HintMsg.ToDeck)
                return cards.OrderBy(c => c.IsCode(Souls, Eye, Illusion))
                    .ThenBy(c => reserveEye && c == SpareEyeTribute())
                    .ThenBy(c => c.IsCode(Pact) && Bot.Hand.Count(h => h.IsCode(Pact)) >= 2)
                    .ThenBy(c => c.IsCode(Souls, Eye)).Take(min).ToList();
            else if (source == ChaosMagician && Bot.HasInMonstersZone(Zennah) && hint == HintMsg.AddToHand) ids = new[] { Burial };
            else if (source == LightDarkRitual && hint == HintMsg.AddToHand)
                ids = ChaosOpening ? new[] { Kuriboh, ChaosKnight, Archfiend } : new[] { Archfiend };
            else if (source == LightDarkRitual && (hint == HintMsg.Release || hint == HintMsg.Remove))
            {
                if (min == 0) return new List<ClientCard>();
                if (magicianStarter == ChaosKnight)
                {
                    // The recovered level-eight starter pays the whole ritual and leaves the hand traps live.
                    var knight = cards.FirstOrDefault(c => c.Id == ChaosKnight);
                    if (knight != null) return new[] { knight };
                }
                if (reserveEye && Bot.HasInGraveyard(Destruction) && Bot.HasInGraveyard(Eye))
                {
                    var queen = cards.FirstOrDefault(c => c.Id == CosmoQueen && c.Location == CardLocation.Grave);
                    if (queen != null) return new[] { queen };
                }
                // Keep the only Dark Magician name for Eye, and Souls for Cross-Sheep.
                if (SphinxViaWitch)
                {
                    var spent = new[] { SkullKnight, Witch, Rod, Illusion };
                    var grave = Bot.Graveyard.Where(c => spent.Contains(c.Id)).ToList();
                    if (grave.Sum(c => c.Level) >= 8)
                    {
                        var material = spent.SelectMany(id => cards.Where(c => c.Id == id && grave.Contains(c))).FirstOrDefault();
                        if (material != null) return new[] { material };
                    }
                }
                ids = SphinxViaWitch ? new[] { CosmoQueen, Driver, Sphinx } : new[] { Destruction, Witch, Driver, DarkMagician };
            }
            else if (source == Selene && hint == HintMsg.SpSummon) ids = new[] { Witch };
            else if (source == Sheep && hint == HintMsg.Discard)
            {
                var redundant = cards.GroupBy(c => c.Id).SelectMany(group => group.Skip(1));
                var expendable = cards.Where(c => !c.IsCode(Illusion, Eye, Deception, Hallowed, Souls, Wanted));
                return redundant.Concat(expendable.OrderByDescending(DiscardValue)).Concat(cards).Distinct().Take(min).ToList();
            }
            else if (source == Sheep && hint == HintMsg.SpSummon) ids = new[] { Souls, Nefertari };
            else if (source == MuRcielago && hint == HintMsg.AddToHand) ids = new[] { Wanted, Deception };
            else if (source == Hallowed && hint == HintMsg.ToGrave && Bot.HasInMonstersZone(IP))
                ids = new[] { Wanted, Deception };
            else if (source == Hallowed && hint == HintMsg.SpSummon)
                ids = Bot.HasInExtra(MuRcielago) && !Bot.HasInMonstersZone(IP) &&
                    !(Bot.HasInMonstersZone(Dragoon) && Bot.HasInMonstersZone(Souls) &&
                      Bot.HasInGraveyard(Sphinx) && Bot.HasInSpellZone(Burial)) ? new[] { MuRcielago, Silvia } : new[] { Silvia, MuRcielago };
            else return null;
            return ids.SelectMany(id => cards.Where(c => c.IsCode(id))).Concat(cards).Distinct().Take(min).ToList();
        }
    }
}
