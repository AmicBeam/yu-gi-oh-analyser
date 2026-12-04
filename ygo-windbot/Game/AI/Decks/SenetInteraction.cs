using System.Collections.Generic;
using System.Linq;
using YGOSharp.OCGWrapper.Enums;

namespace WindBot.Game.AI.Decks
{
    public sealed partial class SenetExecutor
    {
        private const int Dharc = 8264361, Duster = 18144506, LightningStorm = 14532163,
            MysticalSpaceTyphoon = 5318639, CosmicCyclone = 8267140, TwinTwisters = 43898403,
            DarkHole = 53129443, Raigeki = 12580477, BlackRose = 73580471;
        private readonly Dictionary<int, int> heartsSummons = new Dictionary<int, int>();
        private bool opponentDrawing;
        private bool recoveredWithMagician;

        private void RegisterInteraction()
        {
            AddExecutor(ExecutorType.Activate, Hearts, SwitchHearts);
            AddExecutor(ExecutorType.Activate, Eye, RescueEyeMaterial);
            AddExecutor(ExecutorType.Activate, Outlaw, () => !Card.IsDisabled() &&
                (ActivateDescription == Util.GetStringId(Outlaw, 2) ? Duel.Player == 1 && Enemy.BattlingMonster != null : ShouldNegate()));
            AddExecutor(ExecutorType.Activate, Buster, () => !Card.IsDisabled() &&
                (ShouldNegate() || OpponentLink() != null && Util.GetBestEnemyMonster() != null && !BackrowAlreadySafe(OpponentLink())));
            // Use the set trap before W:P would banish itself and break the Quick Link Summon.
            AddExecutor(ExecutorType.Activate, Impulse, () => Card.Location == CardLocation.SpellZone &&
                HasCharmersMaterials() && ShouldNegate());
            AddExecutor(ExecutorType.Activate, WP, () => ActivateDescription == Util.GetStringId(WP, 0) &&
                !Card.IsDisabled() && ShouldNegate());
            AddExecutor(ExecutorType.Activate, Impulse, () => Card.Location == CardLocation.SpellZone && ShouldNegate());
            AddExecutor(ExecutorType.Activate, Gamma, ShouldNegate);
            AddExecutor(ExecutorType.Activate, Ash, () => ShouldNegate() && DefaultAshBlossomAndJoyousSpring());
            AddExecutor(ExecutorType.Activate, Illusion, () => Card.Location == CardLocation.MonsterZone &&
                !Card.IsDisabled() && ShouldNegate());
            AddExecutor(ExecutorType.Activate, Dragoon, UseDragoon);
            AddExecutor(ExecutorType.Activate, Impulse, () => !HasCharmersMaterials() && CanUseHandImpulse());
            AddExecutor(ExecutorType.Activate, Silvia, () => !Card.IsDisabled() && ShouldNegate());
            // W:P and I:P alone share both type and attribute, so they cannot revive each other.
            AddExecutor(ExecutorType.Activate, Impulse, () => CanUseHandImpulse() &&
                !(HasCharmersMaterials() && (Bot.HasInMonstersZone(Dragoon, faceUp: true) || Bot.HasInGraveyard(CharmersPartners))));
        }

        private bool ShouldSetImpulse()
        {
            return !Bot.HasInSpellZone(Impulse) &&
                (Bot.Hand.Count > 1 || !Bot.HasInMonstersZone(Dragoon, notDisabled: true, faceUp: true));
        }

        private bool HasCharmersMaterials()
        {
            return Bot.HasInExtra(Charmers) && Bot.HasInMonstersZone(WP, faceUp: true) &&
                (Bot.HasInMonstersZone(IP, notDisabled: true, faceUp: true) ||
                 Bot.HasInMonstersZone(WP, notDisabled: true) && Bot.HasInMonstersZone(Dragoon, faceUp: true));
        }

        private bool CanUseHandImpulse()
        {
            // On the opponent's first turn the permanent LIGHT lock would switch off our Nefertari opener.
            return Card.Location == CardLocation.Hand &&
                !(Duel.Turn == 1 && Duel.Player == 1 && Bot.HasInHand(Nefertari)) && ShouldNegate();
        }

        private bool RescueEyeMaterial()
        {
            var link = OpponentLink();
            if (Duel.Player != 1 || link == null || !link.IsActivateCode(24224830, 24508238, 83764718) ||
                !Bot.HasInMonstersZone(Dragoon) || !Bot.HasInExtra(Buster) || Card.IsDisabled()) return false;
            var material = Bot.Graveyard.FirstOrDefault(c => c.Id == Destruction && TargetedBy(link, c));
            if (material == null) return false;
            AI.SelectCard(material);
            return true;
        }

        private ChainInfo OpponentLink()
        {
            var link = Duel.CurrentChainInfo.LastOrDefault();
            return link != null && link.ActivatePlayer == 1 &&
                !Duel.NegatedChainIndexList.Contains(Duel.CurrentChain.Count) ? link : null;
        }

        private bool TargetedBy(ChainInfo link, ClientCard card)
        {
            return link.Targets.Contains(card) || link.Targets.Count == 0 && Duel.LastChainTargets.Contains(card);
        }

        private bool BackrowRemoval(ChainInfo link)
        {
            return link.IsActivateCode(Duster) || BlackRoseSweep(link) ||
                link.IsActivateCode(LightningStorm) && link.HasAnnounce(Util.GetStringId(LightningStorm, 1)) ||
                (link.IsActivateCode(MysticalSpaceTyphoon, CosmicCyclone, TwinTwisters) ||
                 link.IsActivateCode(ChaosMagician) && link.ActivateDescription == Util.GetStringId(ChaosMagician, 1) ||
                 link.IsActivateCode(LittleKnight) && link.ActivateDescription == Util.GetStringId(LittleKnight, 0)) &&
                 Bot.GetSpells().Any(c => TargetedBy(link, c));
        }

        private bool BackrowAlreadySafe(ChainInfo link)
        {
            return BackrowRemoval(link) && !BlackRoseSweep(link) &&
                Bot.GetMonsters().Any(c => c.IsFaceup() && c.IsCode(ChaosMagician) && !c.IsDisabled());
        }

        private bool BlackRoseSweep(ChainInfo link)
        {
            return link.IsActivateCode(BlackRose) && link.ActivateDescription == Util.GetStringId(BlackRose, 0);
        }

        private bool MonsterSweep(ChainInfo link)
        {
            return link.IsActivateCode(Raigeki, DarkHole) || BlackRoseSweep(link) ||
                link.IsActivateCode(LightningStorm) && link.HasAnnounce(Util.GetStringId(LightningStorm, 0));
        }

        private bool ExposedToSweep(ChainInfo link, ClientCard card)
        {
            if (link.IsActivateCode(LightningStorm) && !card.IsAttack()) return false;
            return card.IsFacedown() || card.IsDisabled() ||
                !(card.IsCode(Dragoon, ChaosMagician) || ImmuneToActivatedEffects(card));
        }

        private bool ShouldNegate()
        {
            var link = OpponentLink();
            if (link == null || BackrowAlreadySafe(link)) return false;
            if (link.IsActivateCode(76103675)) return Bot.LifePoints <= 200; // Sparks
            if (link.IsActivateCode(70368879)) return false; // Upstart Goblin
            if (link.IsActivateCode(14087893, 97268402, 74003290, 10045474) &&
                Bot.GetMonsters().Any(c => ImmuneToActivatedEffects(c) && TargetedBy(link, c))) return false;
            if (link.IsActivateCode(97268402, 10045474)) // Effect Veiler, Infinite Impermanence
            {
                var targets = Bot.GetMonsters().Where(c => TargetedBy(link, c)).ToList();
                if (targets.Count > 0) return targets.Any(c => !c.IsDisabled() &&
                    (Duel.CurrentChainInfo.Any(l => l.ActivatePlayer == 0 && l.RelatedCard == c) ||
                     c.IsCode(WP, IP, Sphinx, Silvia, Buster, ChaosMagician, ChaosKnight) || c.IsFloodgate()));
            }
            if (MonsterSweep(link))
            {
                return Bot.GetMonsters().Any(c => ExposedToSweep(link, c)) ||
                    BlackRoseSweep(link) && Bot.GetSpells().Count > 0 &&
                    !Bot.GetMonsters().Any(c => c.IsFaceup() && c.IsCode(ChaosMagician) && !c.IsDisabled());
            }
            // Hand traps, sweepers and unknown engine effects can all stop a live line.
            return true;
        }

        private bool ImmuneToActivatedEffects(ClientCard card)
        {
            return card.IsFaceup() && !card.IsDisabled() && (card.IsCode(Sphinx) && card.EquipCards.Count > 0 ||
                card.IsCode(ChaosKnight) && Bot.Graveyard.Any(c => c.IsSpell() && c.HasType(CardType.Ritual)));
        }

        private bool HasAvailableBoardNegate()
        {
            return Bot.GetMonsters().Any(c => c.IsFaceup() && !c.IsDisabled() &&
                (c.IsCode(Silvia) || c.IsCode(Dragoon) && c != spentDragoon && Bot.Hand.Count > 0));
        }

        private bool SwitchHearts()
        {
            var link = OpponentLink();
            if (link == null || Card.IsDisabled() || ActivateDescription != Util.GetStringId(Hearts, 1)) return false;
            bool mageOnline = Bot.GetMonsters().Any(c => c.IsFaceup() && c.IsCode(ChaosMagician) && !c.IsDisabled());
            bool protectBack = BackrowRemoval(link) && !mageOnline;
            bool sweep = MonsterSweep(link);
            bool ritualInGrave = Bot.Graveyard.Any(c => c.HasType(CardType.Spell) && c.HasType(CardType.Ritual));
            // A relay saves one monster. A live negate can save the whole board from the same sweep.
            if (sweep && Bot.GetMonsters().Count(c => ExposedToSweep(link, c)) > 1 &&
                HasAvailableBoardNegate()) return false;
            var costs = Bot.GetMonsters().Where(c => c.IsFaceup() && c.Level >= 7 && !c.IsExtraCard())
                .OrderByDescending(c => TargetedBy(link, c)).ThenBy(c => c.IsCode(Sphinx) && c.EquipCards.Count > 0)
                .ThenBy(c => c.IsCode(ChaosMagician, ChaosKnight)).ThenBy(c => c.Attack);
            foreach (var cost in costs)
            {
                bool targeted = TargetedBy(link, cost);
                bool immune = ImmuneToActivatedEffects(cost);
                bool exposed = sweep && ExposedToSweep(link, cost);
                bool rescue = targeted && !immune;
                if (!rescue && (cost.IsCode(ChaosMagician) && mageOnline || cost.IsCode(Sphinx) && cost.EquipCards.Count > 0)) continue;
                var incoming = Bot.Hand.Where(c => !c.IsCode(cost.Id) && c.IsCode(ChaosMagician, ChaosKnight, Archfiend, Kuriboh))
                    .OrderByDescending(c => c.IsCode(ChaosMagician)).ThenByDescending(c => c.IsCode(ChaosKnight))
                    .ThenByDescending(c => c.Attack).FirstOrDefault(c =>
                        (protectBack && c.IsCode(ChaosMagician)) ||
                        (exposed && (c.IsCode(ChaosMagician) || c.IsCode(ChaosKnight) && ritualInGrave)) ||
                        (rescue && !sweep) ||
                        (!sweep && !BackrowAlreadySafe(link) && c.IsCode(ChaosMagician) && !mageOnline &&
                         !recoveredWithMagician && Bot.Graveyard.Any(g => g.IsSpell()) &&
                         cost.IsCode(Witch, DarkMagician, CosmoQueen, Driver) && !ShouldNegate()));
                if (incoming == null) continue;
                // Returning the cost can shuffle the hand and reuse its ClientCard slots.
                heartsSummons[Duel.CurrentChain.Count + 1] = incoming.Id;
                AI.SelectCard(cost);
                return true;
            }
            return false;
        }

        public override void OnChainEnd()
        {
            base.OnChainEnd();
            heartsSummons.Clear();
        }

        private bool StopUnderDraw()
        {
            if (!opponentDrawing || Duel.Player != 0 || Duel.Turn > 1 && Duel.Phase != DuelPhase.Main2) return false;
            return HasAvailableBoardNegate() || Bot.GetMonsters().Any(c => c.IsCode(Sphinx) &&
                !c.IsDisabled() && c.EquipCards.Count > 0);
        }

        private void RegisterOpening()
        {
            // Prefer a starter that reaches the long route before independent extenders occupy its zones.
            AddExecutor(ExecutorType.Activate, Pact, () => FreshOpening() && UsePact());
            AddExecutor(ExecutorType.Activate, Sphinx, () => FreshOpening() && Card.Location == CardLocation.Hand && UseSphinx());
            AddExecutor(ExecutorType.Summon, Nefertari, () => {
                if (!FreshOpening()) return false;
                pactLine = true;
                return true;
            });
            AddExecutor(ExecutorType.Summon, Rod, () => FreshOpening() && StartMagicianLine());
            foreach (int id in new[] { Illusion, Curtain, Journey, Kuriboh, ChaosKnight })
                AddExecutor(ExecutorType.Activate, id, () => FreshOpening() && Card.Location == CardLocation.Hand && StartMagicianLine());
        }

        private bool FreshOpening()
        {
            return !pactLine && Duel.CurrentChain.Count == 0 && CanStartRoute();
        }

        private bool UseRod()
        {
            if (Card.Location == CardLocation.MonsterZone) return !Card.IsDisabled();
            var tribute = Bot.GetMonsters().FirstOrDefault(c => c.IsFaceup() && c.HasRace(CardRace.SpellCaster) &&
                c.IsCode(Souls, DarkMagician, CosmoQueen) && !Bot.HasInHand(Rod));
            if (tribute == null) return false;
            AI.SelectCard(tribute);
            return true;
        }

        private bool UseWitch()
        {
            if (Card.Location == CardLocation.MonsterZone) return !Card.IsDisabled();
            if (Card.Location != CardLocation.Grave) return false;
            var cost = WitchRevivalPayment(Bot.Hand.Concat(Bot.GetSpells()));
            if (cost == null) return false;
            AI.SelectCard(cost);
            return true;
        }

        private ClientCard WitchRevivalPayment(IEnumerable<ClientCard> cards)
        {
            // Face-up Deception sets itself again in the End Phase after it goes to the grave.
            return cards.FirstOrDefault(c => c.Location == CardLocation.SpellZone && c.IsFaceup() && c.IsCode(Deception)) ??
                cards.Where(c => c.Location == CardLocation.Hand && DiscardValue(c) >= 2 &&
                    (Bot.Hand.Count > 1 || !Bot.HasInMonstersZone(Dragoon))).OrderByDescending(DiscardValue).FirstOrDefault();
        }

        private bool ExpendableLinkBody(ClientCard c)
        {
            return c.IsFaceup() && (LinkMaterial(c) || c.IsCode(Dharc, Kuriboh, Driver, DarkMagician, CosmoQueen));
        }

        private bool SummonDharc()
        {
            if (!Enemy.Graveyard.Any(c => c.IsMonster() && c.HasAttribute(CardAttribute.Dark))) return false;
            var bodies = Bot.GetMonsters().Where(ExpendableLinkBody).OrderBy(c => c.Attack).ToList();
            var dark = bodies.FirstOrDefault(c => c.HasAttribute(CardAttribute.Dark));
            var other = bodies.FirstOrDefault(c => c != dark);
            if (dark == null || other == null) return false;
            AI.SelectMaterials(new[] { dark, other }, HintMsg.LinkMaterial);
            return true;
        }

        private bool UseDharc()
        {
            if (Card.Location == CardLocation.Grave) return true;
            if (Card.IsDisabled()) return false;
            AI.SelectCard(Enemy.Graveyard.Where(c => c.IsMonster() && c.HasAttribute(CardAttribute.Dark))
                .OrderByDescending(c => c.Attack).ToList());
            return true;
        }

        private bool MakeFollowupIP()
        {
            if (Bot.HasInMonstersZone(IP) || Duel.Turn == 1 && pactLine ||
                !Bot.HasInExtra(LittleKnight) || Duel.Phase == DuelPhase.Main1 && Duel.Turn > 1) return false;
            var bodies = Bot.GetMonsters().Where(c => ExpendableLinkBody(c) && !c.HasType(CardType.Link))
                .OrderBy(c => c.Attack).Take(2).ToList();
            if (bodies.Count < 2) return false;
            AI.SelectMaterials(bodies, HintMsg.LinkMaterial);
            return true;
        }

        public override ClientCard OnSelectAttacker(IList<ClientCard> attackers, IList<ClientCard> defenders)
        {
            var lethal = attackers.Where(c => (defenders.Count == 0 || c.CanDirectAttack) && c.Attack >= Enemy.LifePoints)
                .OrderBy(c => c.Attack).FirstOrDefault();
            if (lethal != null) return lethal;
            // Clear the last visible defense-position monster with the least attack power needed.
            if (attackers.Count > 1 && defenders.Count == 1 && defenders[0].IsFaceup() && defenders[0].IsDefense())
            {
                var blocker = defenders[0];
                foreach (var attacker in attackers.OrderBy(c => c.GetAttackPower()))
                {
                    attacker.RealPower = attacker.GetAttackPower();
                    blocker.RealPower = blocker.GetDefensePower();
                    if (OnPreBattleBetween(attacker, blocker) && attacker.RealPower > blocker.RealPower) return attacker;
                }
            }
            var buster = attackers.FirstOrDefault(c => c.IsCode(Buster) && !c.IsDisabled());
            if (buster != null && defenders.Count(c => c.IsFaceup() && c.GetDefensePower() < buster.Attack) >= 2)
                return buster;
            return base.OnSelectAttacker(attackers, defenders);
        }
    }
}
