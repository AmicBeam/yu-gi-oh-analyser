using System.Collections.Generic;
using System.Linq;
using YGOSharp.OCGWrapper;
using YGOSharp.OCGWrapper.Enums;

namespace WindBot.Game.AI.Decks
{
    [Deck("Senet", "AI_Senet", "Experimental")]
    public sealed partial class SenetExecutor : DefaultExecutor
    {
        private const int Sphinx = 47095439, Nefertari = 84512726, Pact = 72278590,
            Journey = 9762295, Burial = 46273941, SkullKnight = 2504891;
        private const int DarkMagician = 46986414, CosmoQueen = 38999506, Driver = 49036338,
            Curtain = 41350417, Eye = 22283204, Dragoon = 37818794, Buster = 53038955,
            Rod = 7084129, Souls = 97631303, Illusion = 12266229;
        private const int Kuriboh = 97462632, Archfiend = 24088928, Hearts = 24749710,
            LightDarkRitual = 33599853, ChaosMagician = 44001993, ChaosKnight = 98684220;
        private const int Outlaw = 24203749, Witch = 72270339, Wanted = 80845034,
            Fuwalos = 42141493, MaxxC = 23434538, Ash = 14558127,
            Droll = 94145021, Gamma = 38814750, Impulse = 40366667, Nibiru = 27204311;
        private const int Deception = 66328392, Hallowed = 94845588, Silvia = 46396218,
            MuRcielago = 73391962, Zennah = 7594154, LittleKnight = 29301450, ContractWitch = 37458564;
        private bool drawEffectActive;
        private bool heartsSearchStopped;
        private bool normalSummonUsed;

        public SenetExecutor(GameAI ai, Duel duel) : base(ai, duel)
        {
            RegisterInteraction();
            AddExecutor(ExecutorType.Activate, MaxxC, () => !DrawingFromOpponent() && DefaultMaxxC());
            AddExecutor(ExecutorType.Activate, Fuwalos, () => Duel.Player == 1 && !DrawingFromOpponent());
            AddExecutor(ExecutorType.Activate, Droll, () => Duel.Player == 1 && !DrawingFromOpponent());
            // Normally establish Dragoon before the search. A normal in hand adds a Journey draw,
            // and an opening Hearts supplies ritual access while the Senet starter develops.
            AddExecutor(ExecutorType.Activate, Curtain, () => FreshOpening() && HasSenetStarter() &&
                (Bot.HasInHand(Illusion) || Bot.HasInHand(Souls) ||
                 !Bot.Hand.Any(c => c.HasType(CardType.Normal)) && !Bot.HasInHand(Hearts)));
            AddExecutor(ExecutorType.Activate, Eye, () => !pactLine && HasSenetStarter() &&
                Bot.HasInMonstersZone(DarkMagician) && Bot.HasInGraveyard(Curtain));
            // Reveal Illusion before Pact in a mixed hand. Either search can carry on if the other is stopped.
            AddExecutor(ExecutorType.Activate, Illusion, () => Card.Location == CardLocation.Hand &&
                FreshOpening() && Bot.HasInHand(Pact));
            // If Nefertari is already in hand, use the normal summon to set both Senet spells
            // before Sphinx takes one of those targets out of the deck.
            AddExecutor(ExecutorType.Summon, Nefertari, () => {
                if (!Bot.HasInHand(Sphinx) ||
                    Bot.HasInHandOrInSpellZone(Burial) || !CanStartRoute()) return false;
                pactLine = true;
                return true;
            });
            AddExecutor(ExecutorType.Activate, Sphinx, UseSphinx);
            AddExecutor(ExecutorType.Activate, Nefertari, () => !Card.IsDisabled() &&
                (Card.Location != CardLocation.Grave || Bot.GetMonsters().Any(c => c.IsCode(Sphinx) && c.EquipCards.Count == 0)));

            // A going-second tribute must happen before committing our first monster.
            AddExecutor(ExecutorType.Summon, Outlaw, () => Enemy.GetMonsters().Count(c => c.IsDefense()) >= 2 && SummonOutlaw());
            AddExecutor(ExecutorType.SpellSet, Impulse, () => StopUnderDraw() && ShouldSetImpulse());
            AddExecutor(ExecutorType.SpellSet, Hearts, () => StopUnderDraw() && !Bot.HasInSpellZone(Hearts) &&
                (!Bot.HasInMonstersZone(Dragoon) || Bot.Hand.Count > 1));
            AddExecutor(ExecutorType.GoToEndPhase, StopUnderDraw);
            // Establish the live ritual before optional extenders spend the searched normal summon.
            AddExecutor(ExecutorType.Summon, Nefertari, () => pactLine && magicianStarter == 0 &&
                Bot.HasInGraveyard(Sphinx) && !Bot.HasInSpellZone(Burial) &&
                (opponentDrawing || Bot.HasInGraveyard(Archfiend) || Bot.HasInHand(ChaosMagician) ||
                 Bot.HasInHandOrInSpellZone(Deception) && !Bot.HasInHand(Burial)));
            AddExecutor(ExecutorType.Activate, Burial, () => opponentDrawing && Bot.HasInGraveyard(Sphinx) &&
                (Card.Location != CardLocation.Hand || !Bot.HasInSpellZone(Burial)));
            // With Hearts already established, Journey can supply a body without spending ritual material.
            AddExecutor(ExecutorType.Activate, Journey, () => ChaosOpening && Bot.GetMonsterCount() == 0 &&
                Bot.HasInSpellZone(Hearts) && Bot.HasInHand(LightDarkRitual) && Bot.HasInExtra(SkullKnight) && UseJourney());
            RegisterOpening();
            RegisterPactLine();
            AddExecutor(ExecutorType.Activate, Kuriboh, () => !ReserveJourneyDiscards() && !ReserveZennahMaterial() && StartMagicianLine() && (
                (!Bot.HasInSpellZone(Hearts) && Bot.GetCardCountInDeck(Hearts) > 0) ||
                (Duel.Player == 1 && Enemy.BattlingMonster != null)));
            AddExecutor(ExecutorType.Activate, Hearts, UseHearts);
            AddExecutor(ExecutorType.Activate, Archfiend, UseArchfiend);
            AddExecutor(ExecutorType.Activate, ChaosKnight, () => Card.Location == CardLocation.Hand && !ReserveZennahMaterial() && StartMagicianLine() ||
                !Card.IsDisabled() && Enemy.GetMonsters().Count + Enemy.GetSpells().Count >= 2);
            AddExecutor(ExecutorType.Activate, ChaosMagician, () => !Card.IsDisabled());
            AddExecutor(ExecutorType.Activate, LightDarkRitual);
            AddExecutor(ExecutorType.SpSummon, ChaosKnight, () => CanUseOptionalChaosBody() &&
                (!Bot.HasInHand(LightDarkRitual) || Bot.HasInGraveyard(Illusion)));
            AddExecutor(ExecutorType.Activate, Illusion, () => Card.Location == CardLocation.Hand && StartMagicianLine());
            AddExecutor(ExecutorType.Activate, Souls, UseSouls);
            AddExecutor(ExecutorType.Activate, Curtain, StartMagicianLine);
            AddExecutor(ExecutorType.Activate, Eye, UseEye);
            AddExecutor(ExecutorType.Activate, Rod, UseRod);
            AddExecutor(ExecutorType.Activate, Wanted, UseWanted);
            AddExecutor(ExecutorType.SpSummon, Witch, SummonWitch);
            AddExecutor(ExecutorType.Activate, Witch, UseWitch);
            AddExecutor(ExecutorType.Activate, Deception, UseDeception);
            AddExecutor(ExecutorType.Activate, Hallowed, UseHallowed);
            AddExecutor(ExecutorType.Activate, MuRcielago, () => !Card.IsDisabled());

            AddExecutor(ExecutorType.Activate, Burial, () => Card.Location != CardLocation.Hand || !Bot.HasInSpellZone(Burial));
            AddExecutor(ExecutorType.Activate, Pact, UsePact);
            AddExecutor(ExecutorType.Activate, Journey, UseJourney);
            AddExecutor(ExecutorType.Summon, Nefertari, () => {
                if (CanStartRoute()) pactLine = true;
                return true;
            });
            AddExecutor(ExecutorType.Summon, Outlaw, SummonOutlaw);
            AddExecutor(ExecutorType.Summon, Rod, StartMagicianLine);
            AddExecutor(ExecutorType.SpSummon, ContractWitch, SummonContractWitch);
            AddExecutor(ExecutorType.Activate, ContractWitch, UseContractWitch);
            // If the second ritual is interrupted, use the remaining link monsters to continue.
            AddExecutor(ExecutorType.SpSummon, Sheep, () => pactLine && LinkPair(Zennah, Witch));
            AddExecutor(ExecutorType.SpSummon, Zennah, SummonZennah);
            AddExecutor(ExecutorType.Activate, Zennah, () => !Card.IsDisabled());
            AddExecutor(ExecutorType.SpSummon, LittleKnight, SummonLittleKnight);
            AddExecutor(ExecutorType.Activate, LittleKnight, UseLittleKnight);
            AddExecutor(ExecutorType.SpSummon, Dharc, SummonDharc);
            AddExecutor(ExecutorType.Activate, Dharc, UseDharc);
            AddExecutor(ExecutorType.SpSummon, IP, MakeFollowupIP);
            AddExecutor(ExecutorType.Repos, DefaultMonsterRepos);
            AddExecutor(ExecutorType.SpellSet, Impulse, ShouldSetImpulse);
            AddExecutor(ExecutorType.SpellSet, Hearts, () => !Bot.HasInSpellZone(Hearts));
            AddExecutor(ExecutorType.SpellSet, Eye, () => !Bot.HasInSpellZone(Eye));
            AddExecutor(ExecutorType.SpellSet, Wanted, () => !Bot.HasInSpellZone(Wanted));
        }

        public override bool OnSelectHand() { return true; }

        public override void OnSummoning()
        {
            base.OnSummoning();
            if (Duel.LastSummonPlayer == 0) normalSummonUsed = true;
        }

        public override void OnNewTurn()
        {
            base.OnNewTurn();
            normalSummonUsed = false;
            opponentDrawing = false;
            recoveredWithMagician = false;
            drawEffectActive = false;
            heartsSearchStopped = false;
            pactLine = false;
            magicianStarter = 0;
            burialDrawResolved = false;
            lateSouls = false;
            reserveEye = false;
            journeyToNefertari = false;
            charmersMaterial = 0;
            littleKnightMaterials = null;
            spentDragoon = null;
        }

        public override void OnChainSolved(int chainIndex)
        {
            base.OnChainSolved(chainIndex);
            var link = Duel.GetCurrentSolvingChainInfo();
            if (chainIndex > 0 && chainIndex <= Duel.CurrentChainInfo.Count && Duel.NegatedChainIndexList.Contains(chainIndex))
            {
                var stopped = Duel.CurrentChainInfo[chainIndex - 1];
                // A face-down Hearts can apply the search as part of the trap activation (description zero).
                if (stopped.ActivatePlayer == 0 && stopped.IsActivateCode(Hearts) &&
                    (stopped.ActivateDescription == Util.GetStringId(Hearts, 0) ||
                     stopped.ActivateDescription == 0 && chainIndex < Duel.CurrentChainInfo.Count &&
                     Duel.CurrentChainInfo[chainIndex].IsActivateCode(Ash))) heartsSearchStopped = true;
            }
            if (link != null && link.ActivatePlayer == 0 && link.IsActivateCode(Pact, Sphinx, Nefertari) &&
                Duel.IsCurrentSolvingChainNegated() && !Bot.HasInHandOrInSpellZone(Burial) &&
                Bot.Hand.Any(c => c.IsCode(Curtain, Eye, Illusion, Rod, Journey, Kuriboh, ChaosKnight)) &&
                !Bot.HasInMonstersZone(Dragoon))
            {
                pactLine = false;
                magicianStarter = 0;
            }
            if (link != null && link.ActivatePlayer == 1 && link.IsActivateCode(MaxxC, Fuwalos) &&
                !Duel.IsCurrentSolvingChainNegated()) opponentDrawing = true;
            if (link != null && link.ActivatePlayer == 0 && link.IsActivateCode(ChaosMagician) &&
                link.ActivateDescription == Util.GetStringId(ChaosMagician, 0)) recoveredWithMagician = true;
            if (link != null && link.ActivatePlayer == 0 && link.IsActivateCode(Burial) &&
                link.ActivateDescription == Util.GetStringId(Burial, 1) && !Duel.IsCurrentSolvingChainNegated())
                burialDrawResolved = true;
            if (link != null && link.ActivatePlayer == 0 && (link.IsActivateCode(Charmers) ||
                link.IsActivateCode(WP, IP) && Duel.IsCurrentSolvingChainNegated()))
                charmersMaterial = 0;
            if (littleKnightMaterials != null && link?.RelatedCard == littleKnightMaterials[1] && Duel.IsCurrentSolvingChainNegated())
                littleKnightMaterials = null;
            if (link != null && link.ActivatePlayer == 0 && link.IsActivateCode(Dragoon) &&
                link.ActivateDescription == Util.GetStringId(Dragoon, 1) && Bot.GetMonsters().Contains(link.RelatedCard))
                spentDragoon = link.RelatedCard;
            if (link != null && link.ActivatePlayer == 0 && link.IsActivateCode(MaxxC, Fuwalos) &&
                !Duel.IsCurrentSolvingChainNegated())
                drawEffectActive = true;
        }

        public override void OnMove(ClientCard card, int previousController, int previousLocation, int currentController, int currentLocation)
        {
            base.OnMove(card, previousController, previousLocation, currentController, currentLocation);
            if (card == spentDragoon && previousLocation == (int)CardLocation.MonsterZone) spentDragoon = null;
            if (littleKnightMaterials != null && previousLocation == (int)CardLocation.MonsterZone &&
                littleKnightMaterials.Contains(card)) littleKnightMaterials = null;
        }

        private bool UseEye()
        {
            if (Duel.Player == 1 && Bot.HasInMonstersZone(Dragoon) && Bot.HasInExtra(Buster))
            {
                var material = Bot.Graveyard.FirstOrDefault(c => c.Id == Destruction);
                if (material != null && Duel.LastChainPlayer != 0)
                {
                    AI.SelectCard(material);
                    return true;
                }
            }
            if (Duel.LastChainPlayer == 1) return Util.GetLastChainCard()?.IsCode(Nibiru) != true;
            if (Duel.Player != 0) return false;
            if (lateSouls && Duel.CurrentChain.Any(c => c.IsCode(ContractWitch))) return true;
            if (lateSouls && Bot.HasInMonstersZone(ContractWitch) && Bot.HasInGraveyard(DarkMagician)) return true;
            if (pactLine && Enemy.HasInMonstersZone(Nibiru) && Bot.HasInGraveyard(DarkMagician)) return true;
            if ((SphinxViaWitch || magicianStarter == Journey) && Bot.HasInMonstersZone(Zennah) &&
                Bot.HasInMonstersZone(ChaosMagician))
            {
                var target = Bot.Graveyard.FirstOrDefault(c => c.IsCode(DarkMagician, Destruction));
                if (target != null) { AI.SelectCard(target); return true; }
            }
            if (ChaosOpening && Bot.HasInMonstersZone(ContractWitch))
            {
                var target = Bot.Graveyard.FirstOrDefault(c => c.Id == DarkMagician);
                if (target != null) { AI.SelectCard(target); return true; }
            }
            return !pactLine || Bot.HasInMonstersZone(WP) ||
                Bot.HasInMonstersZone(Sheep) && (magicianStarter != 0 || !Bot.HasInMonstersZone(ChaosMagician));
        }

        private bool UseSouls()
        {
            if (Card.Location != CardLocation.Hand) return false;
            if (pactLine) AI.SelectCard(Witch, DarkMagician);
            else AI.SelectCard(DarkMagician, Witch, CosmoQueen);
            return true;
        }

        private bool DrawingFromOpponent()
        {
            return drawEffectActive || Duel.CurrentChain.Any(c => c.Controller == 0 && c.IsCode(MaxxC, Fuwalos));
        }

        private bool SummonWitch()
        {
            // Once the links are established, reserve the last Sinful Spoils card and a zone for Silvia.
            if (pactLine && Bot.HasInMonstersZone(WP) && (!Bot.HasInMonstersZone(Silvia) ||
                Bot.HasInMonstersZone(Dragoon) && Bot.Hand.Count <= 2)) return false;
            if (ChaosOpening && Bot.HasInMonstersZone(Destruction) && Bot.HasInMonstersZone(Silvia) &&
                Bot.HasInMonstersZone(WP) && Bot.HasInExtra(IP) && Bot.Hand.Count >= 3)
            {
                AI.SelectCard(Bot.Hand.Where(c => c != Card).OrderByDescending(DiscardValue).First());
                return true;
            }
            var cost = Bot.Hand.Where(c => c != Card && DiscardValue(c) >= 2)
                .OrderByDescending(DiscardValue).FirstOrDefault();
            if (cost == null && Bot.GetMonsterCount() == 0)
                cost = Bot.Hand.FirstOrDefault(c => c != Card && c.IsCode(Witch));
            if (cost == null) return false;
            AI.SelectCard(cost);
            return true;
        }

        private bool SummonOutlaw()
        {
            // Hand and opposing tributes are available only while our monster zone is empty.
            if (Bot.GetMonsterCount() != 0) return false;
            int tributes = Enemy.GetMonsterCount();
            // After a stopped Hearts search, Black Chaos in hand cannot switch in on an empty board.
            bool strandedMage = heartsSearchStopped && !Bot.HasInHand(LightDarkRitual) && !HasSenetStarter();
            return tributes + Bot.Hand.Count(c => c != Card && c.HasType(CardType.Monster) &&
                (c.IsCode(Outlaw) || DiscardValue(c) >= 2 || strandedMage && c.IsCode(ChaosMagician))) >= 2;
        }

        private bool UseDeception()
        {
            if (Card.IsDisabled()) return false;
            if (lateSouls && ActivateDescription == Util.GetStringId(Deception, 0))
            {
                if (!Bot.HasInMonstersZone(Zennah) || !Bot.HasInMonstersZone(ChaosMagician) ||
                    !Bot.HasInHandOrInSpellZone(Burial)) return false;
                var tribute = reserveEye ? SpareEyeTribute() : null;
                if (tribute != null) AI.SelectCard(tribute);
                else AI.SelectCard(ChaosMagician);
                return true;
            }
            if (pactLine && magicianStarter == 0 && Bot.HasInMonstersZone(Zennah) && !Bot.HasInMonstersZone(Sphinx)) return false;
            if (ActivateDescription != Util.GetStringId(Deception, 0)) return true;
            if (magicianStarter != 0)
            {
                int tribute = magicianStarter == Journey || SphinxViaWitch ? Archfiend : Witch;
                if (tribute == Archfiend && !Bot.HasInMonstersZone(ChaosMagician)) return false;
                var target = Bot.Hand.Concat(Bot.GetMonsters()).FirstOrDefault(c => c.IsCode(tribute));
                if (target == null) return false;
                AI.SelectCard(target);
                return true;
            }
            if (pactLine && Bot.HasInMonstersZone(ChaosMagician) && Bot.HasInMonstersZone(Sphinx) &&
                Bot.HasInMonstersZone(Archfiend))
            {
                AI.SelectCard(Archfiend);
                return true;
            }
            if (pactLine && Bot.HasInHand(Illusion))
            {
                AI.SelectCard(Illusion);
                return true;
            }
            var cost = Bot.Hand.Concat(Bot.GetMonsters()).Where(c => c.HasType(CardType.Monster) &&
                !c.IsCode(Sphinx, Dragoon, Buster, Silvia, ChaosMagician) &&
                (!pactLine || c.Location == CardLocation.Hand))
                .OrderByDescending(c => c.IsCode(Archfiend) || c.IsCode(Witch) && c.Location == CardLocation.MonsterZone)
                .ThenByDescending(DiscardValue).FirstOrDefault();
            if (cost == null) return false;
            AI.SelectCard(cost);
            return true;
        }

        private bool UseWanted()
        {
            if (Card.Location == CardLocation.Grave)
            {
                AI.SelectCard(Deception);
                return true;
            }
            // WANTED can search at chain link two and still pay for Hallowed at chain link one.
            if (Duel.LastChainPlayer == 0 && Duel.LastChainLocation == CardLocation.SpellZone &&
                Util.GetLastChainCard()?.IsCode(Hallowed) == true) return true;
            // Keep it in hand while Hallowed still needs a Sinful Spoils card.
            return !pactLine || Bot.HasInMonstersZone(Silvia) || Bot.HasInHandOrInSpellZone(Deception) ||
                !(Bot.HasInGraveyard(Hallowed) || Bot.HasInHand(Hallowed));
        }

        private bool UseHallowed()
        {
            if (Card.Location != CardLocation.Grave) return true;
            if (lateSouls && !Bot.HasInMonstersZone(Sheep)) return false;
            if (magicianStarter != 0 && !Bot.HasInMonstersZone(WP) &&
                !(Bot.HasInMonstersZone(Sheep) && Bot.HasInMonstersZone(Dragoon))) return false;
            var spent = Bot.Graveyard.FirstOrDefault(c => c.IsCode(Silvia, MuRcielago));
            if (spent == null || pactLine && !Bot.HasInHandOrInSpellZone(Deception) && !Bot.HasInHandOrInSpellZone(Wanted)) return false;
            AI.SelectCard(spent);
            return true;
        }

        private static bool LinkMaterial(ClientCard card)
        {
            return card.IsFaceup() && card.IsCode(Rod, Souls, Archfiend, Witch, MuRcielago, Zennah);
        }

        private ClientCard SpareSpell()
        {
            return Bot.Hand.FirstOrDefault(c => c.IsCode(LightDarkRitual, Wanted) ||
                c.IsSpell() && Bot.Hand.Count(other => other.IsCode(c.Id)) > 1);
        }

        private bool SummonContractWitch()
        {
            if (Bot.HasInHand(Sphinx) || Bot.HasInMonstersZone(Sphinx) || SpareSpell() == null) return false;
            var pair = Bot.GetMonsters().Where(LinkMaterial).GroupBy(c => c.Race)
                .FirstOrDefault(group => group.Count() >= 2);
            if (pair == null) return false;
            AI.SelectMaterials(pair.Take(2).ToList(), HintMsg.LinkMaterial);
            return true;
        }

        private bool UseContractWitch()
        {
            if (Card.IsDisabled()) return false;
            if (pactLine && ActivateDescription != Util.GetStringId(ContractWitch, 1))
            {
                if (ChaosOpening) AI.SelectCard(LightDarkRitual, Hearts, Curtain, Eye);
                else if (magicianStarter != 0) AI.SelectCard(Curtain, Eye);
                else
                {
                    var spent = Bot.Hand.Where(c => c.IsCode(Pact, Curtain) && Bot.HasInGraveyard(c.Id)).Take(2).ToList();
                    // Two spent spells already fund the two-card Souls draw.
                    reserveEye = spent.Count == 1 && SpareEyeTribute() != null && SphinxEquip() != null &&
                        Bot.HasInExtra(Buster) && Bot.HasInHand(Eye) && Bot.HasInSpellZone(Burial) && burialDrawResolved;
                    lateSouls = burialDrawResolved && Bot.HasInHand(Eye) && Bot.HasInSpellZone(Burial) &&
                        (spent.Count == 0 || reserveEye);
                    if (reserveEye) AI.SelectCard(spent[0]);
                    else if (lateSouls) AI.SelectCard(Burial);
                    else AI.SelectCard(Driver, Burial, CosmoQueen);
                }
                return true;
            }
            if (ActivateDescription == Util.GetStringId(ContractWitch, 1)) return true;
            var cost = SpareSpell();
            if (cost == null) return false;
            AI.SelectCard(cost);
            return true;
        }

        private bool SummonZennah()
        {
            if (Bot.GetCardCountInDeck(Archfiend) == 0 || Bot.HasInMonstersZone(Zennah)) return false;
            var field = Bot.GetMonsters().Where(LinkMaterial).ToList();
            var hand = Bot.Hand.FirstOrDefault(c => c.IsCode(Archfiend, ChaosKnight, Outlaw));
            if (hand != null) field.Add(hand);
            // Zennah is Link-5. An incomplete pair lets the core fill the missing value
            // with live disruptions that were never offered as expendable material.
            var materials = Util.GetLinkMaterials(field, 5, 2).OrderBy(group => group.Count)
                .FirstOrDefault(group => Util.GetBotAvailZonesFromExtraDeck(group) != 0);
            if (materials == null) return false;
            AI.SelectMaterials(materials, HintMsg.LinkMaterial);
            return true;
        }

        private bool SummonLittleKnight()
        {
            var materials = Bot.GetMonsters().Where(LinkMaterial).OrderByDescending(c => c.IsExtraCard()).ToList();
            if (materials.Count < 2 || !materials[0].IsExtraCard() || Enemy.GetMonsterCount() == 0 ||
                Duel.Phase == DuelPhase.Main1 && !Enemy.GetMonsters().Any(c => c.GetDefensePower() >= 2500))
                return false;
            AI.SelectMaterials(materials.Take(2).ToList(), HintMsg.LinkMaterial);
            return true;
        }

        private bool UseLittleKnight()
        {
            if (Card.IsDisabled()) return false;
            var target = Util.GetBestEnemyMonster(true, true);
            if (ActivateDescription == Util.GetStringId(LittleKnight, 1))
            {
                var link = OpponentLink();
                if (link == null || target == null) return false;
                var save = Bot.GetMonsters().Where(c => c.IsFaceup() && TargetedBy(link, c))
                    .OrderByDescending(c => c.Attack).FirstOrDefault();
                if (save == null && !link.IsActivateCode(12580477, 53129443, 73580471)) return false;
                AI.SelectCard(save ?? Card);
                AI.SelectNextCard(target);
                return true;
            }
            var remove = Util.GetBestEnemyCard(false, true);
            if (remove == null) return false;
            AI.SelectCard(remove);
            return true;
        }

        private bool UseSphinx()
        {
            if (Card.Location == CardLocation.Hand)
            {
                if (CanStartRoute()) pactLine = true;
                return true;
            }
            if (Card.IsDisabled() || Duel.LastChainPlayer == 0) return false;
            var threats = Enemy.GetMonsters().Where(c => c.IsFaceup() && !c.HasType(CardType.Link)).ToList();
            if (Duel.Turn == 1 && Duel.Player == 0 && threats.Count == 1 && threats[0].IsCode(Nibiru)) return false;
            if (threats.Count == 0 || !(Duel.Player == 0 || threats.Count >= 2 || Enemy.BattlingMonster != null ||
                Duel.Phase == DuelPhase.End || threats.Any(c => c.IsFloodgate() || c.IsMonsterShouldBeDisabledBeforeItUseEffect())))
                return false;
            var normal = Bot.GetSpells().Concat(Bot.GetMonsters()).Where(c => c.IsFaceup() &&
                (c.IsCode(Driver, DarkMagician, CosmoQueen, SkullKnight) || c.HasType(CardType.Normal)))
                .OrderByDescending(c => c.IsCode(Driver, SkullKnight)).ThenBy(c => c.Attack).FirstOrDefault();
            if (normal != null) AI.SelectCard(normal);
            return true;
        }

        private bool ReserveJourneyDiscards()
        {
            return magicianStarter == Journey && Duel.Turn == 1 && Bot.Hand.Count <= 2 &&
                Bot.HasInMonstersZone(Dragoon) && Bot.HasInMonstersZone(Silvia) &&
                Bot.HasInMonstersZone(WP) && Bot.HasInMonstersZone(IP);
        }

        private bool UseJourney()
        {
            // At the completed magician board, keep a second discard for the revived Dragoon.
            if (SphinxViaWitch && Duel.Turn == 1 && Card.Location == CardLocation.Hand && Bot.Hand.Count <= 2 &&
                !Bot.Hand.Any(c => c.HasType(CardType.Normal)) && Bot.HasInMonstersZone(Dragoon) &&
                Bot.HasInMonstersZone(Silvia) && Bot.HasInMonstersZone(WP) && Bot.HasInMonstersZone(IP)) return false;
            return StartMagicianLine();
        }

        private bool StartMagicianLine()
        {
            if (!pactLine && CanStartRoute())
            {
                // Take the Senet engine first in a mixed hand. Other engines remain playable if it is stopped.
                if (!Card.IsCode(Pact, Sphinx, Nefertari) && HasSenetStarter())
                    return false;
                magicianStarter = Card.Id;
                pactLine = true;
            }
            return true;
        }

        private bool HasSenetStarter()
        {
            return Bot.Hand.Any(c => c.IsCode(Pact, Sphinx, Nefertari));
        }

        private bool CanStartRoute()
        {
            return Duel.Player == 0 && Bot.GetMonsters().All(c => c.IsCode(Dragoon, Outlaw, Gamma, Driver)) && Bot.HasInExtra(Destruction) &&
                Bot.HasInExtra(ContractWitch) && !Bot.HasInSpellZone(Burial);
        }

        private bool UsePact()
        {
            if (Card.Location != CardLocation.Grave)
            {
                if (CanStartRoute() &&
                    Bot.GetCardCountInDeck(Nefertari) > 0 && Bot.GetCardCountInDeck(Sphinx) > 0)
                    pactLine = true;
                return true;
            }
            if (journeyToNefertari && Bot.HasInSpellZone(Burial)) return false;
            if (pactLine)
            {
                if (Bot.HasInHand(Nefertari) || Bot.HasInHandOrInSpellZone(Journey)) return false;
                // With the search negated, the extra body is still available.
                pactLine = false;
            }
            // The grave effect locks monster activations to Zombies for the rest of this turn.
            return !Bot.Hand.Any(c => c.IsCode(Illusion, Kuriboh, ChaosKnight, Souls)) &&
                (!Bot.HasInHand(LightDarkRitual) || !Bot.HasInHand(ChaosMagician));
        }

        private bool UseHearts()
        {
            if (Card.IsDisabled()) return false;
            if (ActivateDescription == Util.GetStringId(Hearts, 1))
                return false; // The switch has its own priority above negates.
            if (Duel.Player == 1 && Bot.HasInHand(Witch) && Bot.HasInGraveyard(Archfiend) &&
                Bot.GetCardCountInDeck(ChaosMagician) == 0 &&
                !Bot.GetMonsters().Any(c => c.IsFaceup() && c.Level >= 7 && !c.IsExtraCard()) &&
                WitchRevivalPayment(Bot.Hand.Concat(Bot.GetSpells())) == null)
            {
                var link = OpponentLink();
                if (link == null || !BackrowRemoval(link)) return false;
            }
            if (ActivateDescription == Util.GetStringId(Hearts, 0) && Duel.Player == 0 && pactLine &&
                magicianStarter == 0 && !Bot.HasInMonstersZone(Sphinx) && Bot.HasInExtra(Zennah) &&
                Bot.GetCardCountInDeck(Archfiend) > 0) return false;
            // Setting Two Hearts already removes it from the deck. Save its discard until the field is restored.
            return CanUseOptionalChaosBody();
        }

        private bool UseDragoon()
        {
            if (Card.IsDisabled()) return false;
            if (ActivateDescription == Util.GetStringId(Dragoon, 1)) return ShouldNegate();
            return Duel.Player == 0 && Duel.CurrentChain.Count == 0 && Enemy.GetMonsterCount() > 0;
        }

        private static int DiscardValue(ClientCard card)
        {
            if (card.IsCode(Archfiend)) return 5;
            if (card.IsCode(Driver, CosmoQueen, LightDarkRitual)) return 4;
            if (card.IsCode(DarkMagician, Wanted, Sphinx)) return 2;
            return 0;
        }

        public override bool OnSelectYesNo(int desc)
        {
            if (desc == Util.GetStringId(Buster, 1))
                return Enemy.GetMonsterCount() + Enemy.GetSpellCount() > 0;
            return base.OnSelectYesNo(desc);
        }

        public override int OnSelectOption(IList<int> options)
        {
            foreach (var option in new[] { Util.GetStringId(Kuriboh, 2), Util.GetStringId(Souls, pactLine ? 0 : 1) })
                if (options.Contains(option)) return options.IndexOf(option);
            return base.OnSelectOption(options);
        }

        public override CardPosition OnSelectPosition(int cardId, IList<CardPosition> positions)
        {
            var data = NamedCard.Get(cardId);
            if (data != null && positions.Contains(CardPosition.FaceUpDefence) &&
                (data.Attack == 0 || Duel.Player == 0 && (Duel.Turn == 1 || Duel.Phase == DuelPhase.Main2) &&
                (data.Attack < 2000 || data.Attack <= data.Defense)))
                return CardPosition.FaceUpDefence;
            return positions.Contains(CardPosition.FaceUpAttack) ? CardPosition.FaceUpAttack : positions[0];
        }

        public override IList<ClientCard> OnSelectTribute(IList<ClientCard> cards, int min, int max, int hint, bool cancelable)
        {
            var ordered = cards.OrderByDescending(c => c.Controller == 1)
                .ThenByDescending(c => c.Controller == 1 ? c.Attack : DiscardValue(c));
            return ordered.Take(min).ToList();
        }

        public override IList<ClientCard> OnSelectCard(IList<ClientCard> cards, int min, int max, int hint, bool cancelable)
        {
            if (cards.Count == 0) return null;
            var chain = Duel.GetCurrentSolvingChainInfo();
            int source = chain != null && chain.ActivatePlayer == 0 ? chain.ActivateId : 0;
            if (littleKnightMaterials != null && hint == HintMsg.LinkMaterial && charmersMaterial == 0)
            {
                var planned = littleKnightMaterials.Where(cards.Contains).Take(max).ToList();
                if (planned.Count >= min) return planned;
            }
            if (charmersMaterial != 0 && Duel.Player == 1 && Bot.HasInExtra(Charmers) &&
                Bot.HasInMonstersZone(charmersMaterial) && Bot.HasInMonstersZone(WP))
            {
                if (hint == HintMsg.SpSummon && cards.Any(c => c.IsCode(Charmers)))
                    return cards.Where(c => c.IsCode(Charmers)).Take(1).ToList();
                // The link procedure may ask for materials after the quick effect's chain link has finished.
                if (cards.All(c => c.Controller == 0 && c.Location == CardLocation.MonsterZone))
                {
                    var pair = cards.Where(c => c.IsCode(charmersMaterial, WP)).Take(max).ToList();
                    if (pair.Count > 0 || min == 0 && cancelable) return pair;
                }
            }
            if (pactLine)
            {
                var choice = SelectPactCards(cards, min, max, hint, source);
                if (choice != null) return choice;
            }
            int[] preferred = null;
            if ((source == Nefertari || source == Journey) && hint == HintMsg.Confirm)
                return cards.OrderByDescending(c => c.Location == CardLocation.Hand).Take(max).ToList();
            if (source == ChaosKnight && hint == HintMsg.Remove)
                return cards.OrderByDescending(c => c.IsFaceup() && c.IsFloodgate())
                    .ThenByDescending(c => c.IsFaceup() && c.IsExtraCard())
                    .ThenByDescending(c => c.IsFaceup() ? c.GetDefensePower() : 0).Take(min).ToList();
            if (source == ChaosMagician && hint == HintMsg.Remove)
                return cards.OrderByDescending(c => c == Util.GetBestEnemyCard(false, true)).Take(min).ToList();
            if (source == Witch && hint == HintMsg.ToGrave)
            {
                var cost = WitchRevivalPayment(cards);
                if (cost != null) return new[] { cost };
            }
            if ((source == Buster || source == Buster + 1) && hint == HintMsg.Destroy)
                return cards.Where(c => c.Controller == 1).OrderByDescending(c => c.Location == CardLocation.MonsterZone)
                    .ThenByDescending(c => c.Attack).Take(min).ToList();
            if (source == Nefertari && hint == HintMsg.Set)
                preferred = Bot.HasInHandOrInSpellZone(Burial) ? new[] { Pact, Journey, Burial } : new[] { Burial, Pact, Journey };
            if (source == Sphinx && hint == HintMsg.AddToHand)
                preferred = Bot.HasInHandOrInSpellZone(Burial) ? new[] { Journey, Pact, Nefertari } : new[] { Burial, Nefertari, Journey };
            if (source == Pact && hint == HintMsg.AddToHand) preferred = new[] { Sphinx, Nefertari };
            if (source == ContractWitch && hint == HintMsg.AddToHand) preferred = new[] { Sphinx, Illusion, ChaosMagician };
            if (source == Journey && hint == HintMsg.SpSummon) preferred = new[] { Nefertari, CosmoQueen, DarkMagician, SkullKnight };
            if (source == Burial && hint == HintMsg.ToGrave)
                return cards.OrderByDescending(c => c.Location == CardLocation.Deck)
                    .ThenByDescending(c => c.IsCode(DarkMagician)).ThenByDescending(c => c.Level).Take(min).ToList();
            if ((source == Burial || source == Sphinx || source == Nefertari) && (hint == HintMsg.Equip || hint == HintMsg.SpSummon))
                preferred = new[] { Sphinx, CosmoQueen, DarkMagician, Driver };
            if (source == Curtain) preferred = hint == HintMsg.SpSummon ? new[] { DarkMagician } : new[] { Eye };
            if (source == Eye && hint == HintMsg.SpSummon)
                preferred = (Duel.Player == 1 && Bot.HasInMonstersZone(Dragoon) || Duel.Player == 0 && Enemy.GetMonsterCount() >= 2) ? new[] { Buster, Dragoon } : new[] { Dragoon, Buster };
            if (source == Rod && hint == HintMsg.AddToHand) preferred = new[] { Curtain, Eye };
            if (source == Witch && hint == HintMsg.Set) preferred = new[] { Deception, Wanted };
            if (source == Deception && hint == HintMsg.AddToHand) preferred = new[] { Hallowed };
            if (source == Hallowed && hint == HintMsg.SpSummon) preferred = new[] { Silvia, MuRcielago };
            if (source == Hallowed && hint == HintMsg.ToGrave) preferred = new[] { Deception, Wanted };
            if (source == MuRcielago && hint == HintMsg.AddToHand) preferred = new[] { Wanted, Deception };
            if (source == Zennah && hint == HintMsg.ToGrave) preferred = new[] { Archfiend, DarkMagician };
            if (source == Illusion && hint == HintMsg.AddToHand) preferred = new[] { Souls, Rod };
            if (source == Hearts && hint == HintMsg.AddToHand) preferred = new[] { Archfiend, ChaosMagician, ChaosKnight };
            if (source == Hearts && hint == HintMsg.Discard && Duel.Player == 1 && cards.Any(c => c.IsCode(Witch)) &&
                (cards.Any(c => c.IsCode(ChaosMagician)) || WitchRevivalPayment(cards.Concat(Bot.GetSpells())) != null))
                return cards.Where(c => c.IsCode(Witch)).Take(min).ToList();
            if (source == Hearts && hint == HintMsg.SpSummon)
            {
                int planned;
                heartsSummons.TryGetValue(Duel.SolvingChainIndex, out planned);
                return cards.OrderByDescending(c => c.Id == planned).ThenByDescending(c => c.IsCode(ChaosMagician))
                    .ThenByDescending(c => c.IsCode(ChaosKnight)).Take(min).ToList();
            }
            if (source == Archfiend && hint == HintMsg.AddToHand) preferred = new[] { ChaosMagician };
            if (source == ChaosMagician && hint == HintMsg.AddToHand) preferred = new[] { Eye, Pact, Curtain };
            if (source == Kuriboh && hint == HintMsg.Set) preferred = new[] { Hearts };
            if (source == LightDarkRitual && hint == HintMsg.AddToHand) preferred = new[] { Kuriboh, ChaosKnight, Archfiend };
            if (source == Illusion && hint == HintMsg.ToDeck && !pactLine && Bot.HasInHand(Pact))
                return cards.OrderByDescending(c => c.IsCode(Illusion)).ThenBy(c => c.IsCode(Pact)).Take(min).ToList();
            if (hint == HintMsg.Discard && Duel.Player == 1 && cards.Count(c => c.IsCode(ChaosMagician)) == 1 &&
                Bot.HasInSpellZone(Hearts, true, true) && Bot.GetMonsters().Any(c => c.IsFaceup() && c.Level >= 7 &&
                    !c.IsExtraCard() && !c.IsCode(ChaosMagician)))
                return cards.OrderBy(c => c.IsCode(ChaosMagician)).ThenByDescending(DiscardValue).Take(min).ToList();
            if (hint == HintMsg.Discard || source == Illusion && hint == HintMsg.ToDeck)
                return cards.OrderByDescending(DiscardValue).Take(min).ToList();
            if (preferred != null)
                return preferred.SelectMany(id => cards.Where(c => c.IsCode(id)))
                    .Concat(cards).Distinct().Take(min).ToList();
            return base.OnSelectCard(cards, min, max, hint, cancelable);
        }
    }
}
