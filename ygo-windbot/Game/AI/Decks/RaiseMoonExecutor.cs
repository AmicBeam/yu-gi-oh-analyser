using System;
using System.Collections.Generic;
using System.Linq;
using WindBot.Game;
using YGOSharp.OCGWrapper;
using YGOSharp.OCGWrapper.Enums;

namespace WindBot.Game.AI.Decks
{
    [Deck("RaiseMoon", "AI_RaiseMoon", "Experimental")]
    public sealed class RaiseMoonExecutor : DefaultExecutor
    {
        private const int Cielo = 75934716, Carol = 11333460, Lapi = 47828069;
        private const int Hiena = 74212164, Cloche = 10611873, Squeeze = 47605577;
        private const int Stars = 46983930, City = 72978038, Brilliance = 9362643;
        private const int NoMoreBets = 73090586, Jackpot = 9484285;
        private const int FallenAndVirtuous = 30271097, Albion = 87746184, Ecclesia = 78397661;
        private const int Zeus = 90448279, ExpurrelyHappiness = 51822687, FlareMetal = 44405066;

        private static readonly int[] DrawSummons = { Cielo, Carol, Lapi, Hiena, Cloche };
        private bool _cityReturnToTop, _starsOnTop;
        private bool _squeezeSearchUsed, _squeezeDrawUsed, _chooseSearchMode;

        public RaiseMoonExecutor(GameAI ai, Duel duel) : base(ai, duel)
        {
            // If simultaneous triggers are offered, put the draw at CL1 first.
            AddExecutor(ExecutorType.Activate, Carol, () => FieldTrigger(2) && DrawAtChainOne());
            AddExecutor(ExecutorType.Activate, Lapi, () => FieldTrigger(1) && DrawAtChainOne());
            foreach (int id in DrawSummons)
                AddExecutor(ExecutorType.Activate, id, () => Card.Location == CardLocation.Hand && (Effect(0) || ActivateDescription == -1));

            AddExecutor(ExecutorType.Activate, Hiena, () => FieldTrigger(1) && ReturnEnemy(true));
            AddExecutor(ExecutorType.Activate, Cloche, () => FieldTrigger(1) && ReturnEnemy(false));
            AddExecutor(ExecutorType.Activate, Jackpot, () => !Card.IsDisabled() &&
                (Effect(2) || ActivateDescription == -1 || Effect(1) && Enemy.GetFieldCount() > 0));
            AddExecutor(ExecutorType.Activate, NoMoreBets, BossEffect);
            AddExecutor(ExecutorType.Activate, _CardId.AshBlossom, DefaultAshBlossomAndJoyousSpring);
            AddExecutor(ExecutorType.Activate, _CardId.EffectVeiler, DefaultEffectVeiler);
            AddExecutor(ExecutorType.Activate, _CardId.GhostOgreAndSnowRabbit, DefaultGhostOgreAndSnowRabbit);
            AddExecutor(ExecutorType.Activate, _CardId.MaxxC, DefaultMaxxC);
            AddExecutor(ExecutorType.Activate, _CardId.MulcharmyPurulia, () => DefaultMaxxC() && DefaultCheckWhetherBotCanDraw());
            AddExecutor(ExecutorType.Activate, _CardId.NibiruThePrimalBeing, UseNibiru);
            AddExecutor(ExecutorType.Activate, FallenAndVirtuous, UseFallenAndVirtuous);
            AddExecutor(ExecutorType.Activate, Albion, () => Card.Location == CardLocation.Grave);
            AddExecutor(ExecutorType.Activate, Ecclesia, RecycleEcclesia);
            AddExecutor(ExecutorType.Activate, Zeus, UseZeus);

            AddExecutor(ExecutorType.Activate, Stars, () => Card.Location != CardLocation.Grave && !_starsOnTop);
            AddExecutor(ExecutorType.Activate, City, () => Card.Location == CardLocation.Hand && !Bot.HasInSpellZone(City));
            AddExecutor(ExecutorType.Summon, Carol);
            AddExecutor(ExecutorType.Activate, Cielo, () => Effect(1) && Bot.GetMonstersInMainZone().Count < 5);
            AddExecutor(ExecutorType.Activate, Cielo, () => Effect(2) && DrawAtChainOne());
            AddExecutor(ExecutorType.Activate, City, () => Card.Location == CardLocation.SpellZone && Card.IsFaceup() && DrawAtChainOne());
            AddExecutor(ExecutorType.SpSummon, NoMoreBets, () => ExtraZoneFree() && !KeepAttackers());
            AddExecutor(ExecutorType.SpSummon, Jackpot, () => Enemy.GetFieldCount() > 0 && !Bot.HasInMonstersZone(Jackpot));
            AddExecutor(ExecutorType.Activate, Lapi, () => Effect(2) && (Enemy.GetFieldCount() > 0 || ExtraZoneFree()));
            AddExecutor(ExecutorType.Activate, Stars, () => Card.Location == CardLocation.Grave && DrawAtChainOne());
            AddExecutor(ExecutorType.Activate, Hiena, () => Effect(2) && DrawAtChainOne());
            AddExecutor(ExecutorType.Activate, Cloche, () => Effect(2) && DrawAtChainOne());
            AddExecutor(ExecutorType.Activate, Brilliance, () => Card.Location == CardLocation.Grave
                ? DrawAtChainOne() : ExtraZoneFree() || !Bot.HasInMonstersZone(Jackpot));
            AddExecutor(ExecutorType.Activate, Squeeze, UseSqueeze);
            AddExecutor(ExecutorType.SpSummon, Jackpot, () => !Bot.HasInMonstersZone(Jackpot) && !KeepAttackers());
            AddExecutor(ExecutorType.SpSummon, Zeus, SummonZeus);
            AddExecutor(ExecutorType.SpellSet, DefaultSpellSet);
            AddExecutor(ExecutorType.Repos, DefaultMonsterRepos);
        }

        public override bool OnSelectHand() => true;

        private bool Effect(int index) => ActivateDescription == Util.GetStringId(Card.Id, index);

        // Generic trigger prompts (221 on the wire) arrive as -1 in WindBot.
        private bool FieldTrigger(int index) => Card.Location == CardLocation.MonsterZone && (Effect(index) || ActivateDescription == -1);

        private bool DrawAtChainOne() => Duel.CurrentChain.Count == 0 && Bot.Deck.Count > 0
            && DefaultCheckWhetherBotCanDraw() && !Card.IsDisabled();

        private bool ExtraZoneFree() => Bot.GetMonstersInExtraZone().Count == 0 &&
            (Enemy.MonsterZone[5] == null || Enemy.MonsterZone[6] == null);

        private bool KeepAttackers() => Duel.Player == 0 && Duel.Phase == DuelPhase.Main1 && Duel.Turn > 1
            && Enemy.GetMonsterCount() == 0 && Bot.GetMonsters().Where(c => c.IsAttack()).Sum(c => c.Attack) >= Enemy.LifePoints;

        private bool ReturnEnemy(bool monster)
        {
            if (Card.IsDisabled()) return false;
            var target = monster ? Util.GetBestEnemyMonster(false, true) : Util.GetBestEnemySpell();
            if (target == null || target.IsShouldNotBeMonsterTarget()) return false;
            AI.SelectCard(target);
            return true;
        }

        private bool BossEffect()
        {
            if (Effect(1)) return !Card.IsDisabled(); // Replace the opponent's search or draw on resolution.
            return (Effect(2) || Effect(3) || Card.Location == CardLocation.Grave && ActivateDescription == -1) && DrawAtChainOne();
        }

        private bool UseFallenAndVirtuous()
        {
            var target = Enemy.GetMonsters().Concat(Enemy.GetSpells())
                .Where(c => c.IsFaceup() && !c.IsShouldNotBeTarget() && !c.IsShouldNotBeSpellTrapTarget())
                .Where(c => !Duel.CurrentChainInfo.Any(link => link.ActivatePlayer == 0 &&
                    link.IsActivateCode(_CardId.EffectVeiler) && link.Targets.Contains(c)))
                .Where(c => c.IsMonster() || c.HasType(CardType.Continuous | CardType.Field | CardType.Equip))
                .OrderByDescending(c => c.IsFloodgate()).ThenByDescending(c => c.GetDefensePower()).FirstOrDefault();
            if (target != null && (Bot.HasInExtra(Albion) || Bot.HasInExtra(Ecclesia)))
            {
                AI.SelectOption(0);
                AI.SelectCard(Albion, Ecclesia);
                AI.SelectNextCard(target);
                return true;
            }
            if (!Bot.HasInMonstersZoneOrInGraveyard(Ecclesia)) return false;
            var revive = Bot.Graveyard.Concat(Enemy.Graveyard).Where(c => c.IsMonster() && c.IsCanRevive())
                .OrderByDescending(c => c.IsCode(Lapi, Carol)).ThenByDescending(c => c.Attack).FirstOrDefault();
            if (revive == null) return false;
            AI.SelectOption(1);
            AI.SelectCard(revive);
            return true;
        }

        private bool UseNibiru()
        {
            if (Duel.Player != 1) return false;
            var faceup = Bot.GetMonsters().Where(c => c.IsFaceup()).ToList();
            // The extra-zone boss is unaffected by Nibiru's tribute on resolution.
            int exposed = faceup.Count(c => !c.IsCode(NoMoreBets) || c.Sequence < 5 || c.IsDisabled());
            if (faceup.Any(c => c.IsCode(NoMoreBets) && (c.Sequence < 5 || c.IsDisabled()))) return false;
            return Enemy.GetMonsters().Count(c => c.IsFaceup()) > exposed;
        }

        private bool SummonZeus()
        {
            if (Duel.Phase != DuelPhase.Main2 || !Bot.GetMonstersInExtraZone().Any(c => c.IsCode(NoMoreBets)))
                return false;
            var material = Bot.GetMonsters().FirstOrDefault(c => c.IsCode(Jackpot) && c.IsFaceup() && c.Overlays.Count == 1);
            if (material == null) return false;
            AI.SelectMaterials(material, HintMsg.XyzMaterial);
            return true;
        }

        private bool UseZeus()
        {
            if (Card.IsDisabled()) return false;
            if (Effect(2) || ActivateDescription == -1)
            {
                AI.SelectCard(ExpurrelyHappiness, FlareMetal);
                return true;
            }
            if (!Effect(1) || Duel.LastChainPlayer == 0) return false;
            int exposed = Bot.GetFieldCount() - 1 - Bot.GetMonstersInExtraZone().Count(c => c.IsCode(NoMoreBets) && !c.IsDisabled());
            return Enemy.GetMonsterCount() > 0 && (Enemy.GetFieldCount() > Math.Max(1, exposed) ||
                Duel.ChainTargets.Contains(Card) && Enemy.GetFieldCount() > exposed);
        }

        private bool RecycleEcclesia()
        {
            if (Card.Location != CardLocation.Grave) return false;
            var target = Util.GetBestEnemyCard(false, true);
            if (target == null || target.IsShouldNotBeMonsterTarget()) return false;
            AI.SelectCard(Albion);
            AI.SelectNextCard(target);
            return true;
        }

        private bool UseSqueeze()
        {
            // If another card can already draw the Stars target, Squeeze may draw in the
            // draw phase, before Droll is live. Otherwise keep the guaranteed redraw.
            if (Duel.Player == 0 && Duel.Phase < DuelPhase.Main1 && Bot.HasInHand(Stars)
                && !Bot.Hand.Any(c => c.IsCode(Hiena, Cloche, Cielo, Carol, City))) return false;
            // When the engine offers just one mode, it may skip the option prompt.
            _chooseSearchMode = !_squeezeSearchUsed && Duel.Player == 1;
            if (Duel.CurrentChain.Count > 0)
                return Duel.Player == 1 && Duel.LastChainPlayer == 1 && DefaultCheckWhetherBotCanDraw()
                    && Bot.Deck.Count > 1 && !_squeezeSearchUsed;
            return DrawAtChainOne() && (!_squeezeDrawUsed || Duel.Player == 1 && !_squeezeSearchUsed);
        }

        public override void OnDraw(int player)
        {
            base.OnDraw(player);
            if (player == 0) _starsOnTop = false;
        }

        public override void OnNewTurn()
        {
            base.OnNewTurn();
            _squeezeDrawUsed = _squeezeSearchUsed = _starsOnTop = false;
        }

        public override void OnChaining(int player, ClientCard card)
        {
            base.OnChaining(player, card);
            if (player == 0 && card.IsCode(Squeeze))
            {
                if (_chooseSearchMode) _squeezeSearchUsed = true;
                else _squeezeDrawUsed = true;
            }
        }

        public override int OnSelectOption(IList<int> options)
        {
            if (options.Contains(1190) && options.Contains(1153) && Duel.GetCurrentSolvingChainInfo()?.IsActivateCode(Albion) == true)
                return options.IndexOf(Duel.Player == 0 ? 1153 : 1190); // Set for their turn, take to hand for ours.
            int search = options.IndexOf(Util.GetStringId(Squeeze, 1));
            int draw = options.IndexOf(Util.GetStringId(Squeeze, 2));
            if (search >= 0 || draw >= 0)
            {
                _chooseSearchMode = search >= 0 && (draw < 0 || Duel.Player == 1);
                return _chooseSearchMode ? search : draw;
            }
            if (options.Contains(Util.GetStringId(City, 1)) && options.Contains(Util.GetStringId(City, 2))
                && Bot.GetMonstersInMainZone().Count < 5 && Bot.Hand.Any(c => c.IsCode(Lapi, Carol)))
                return options.IndexOf(Util.GetStringId(City, 1));
            foreach (int option in new[] { Util.GetStringId(Stars, 4), Util.GetStringId(City, 2),
                Util.GetStringId(City, _cityReturnToTop ? 4 : 5) })
                if (options.Contains(option)) return options.IndexOf(option);
            return base.OnSelectOption(options);
        }

        private int DrawPriority(ClientCard c)
        {
            if (c.IsCode(Hiena) && Enemy.GetMonsterCount() > 0) return 100;
            if (c.IsCode(Cloche) && Enemy.GetSpellCount() > 0) return 95;
            if (c.IsCode(Cielo) && !Bot.HasInMonstersZone(Cielo) &&
                (c.Location != CardLocation.Deck || !Bot.HasInHand(Cielo))) return 85;
            if (c.IsCode(Lapi) && !Bot.HasInMonstersZone(Lapi)) return 82;
            if (c.IsCode(Lapi, Carol)) return 80;
            if (DrawSummons.Contains(c.Id)) return 60;
            return 0;
        }

        public override IList<ClientCard> OnSelectCard(IList<ClientCard> cards, int min, int max, int hint, bool cancelable)
        {
            if (hint == Util.GetStringId(Stars, 2))
            {
                // This selection happens at resolution, after the opponent can negate Stars.
                _starsOnTop = true;
                return cards.OrderByDescending(DrawPriority).Take(1).ToList();
            }
            if (hint == HintMsg.ToDeck && cards.All(c => c.Controller == 0))
            {
                if (Duel.GetCurrentSolvingChainInfo()?.IsActivateCode(City) == true)
                {
                    // Drawing either extender puts it on the field and draws the reserved card at CL1.
                    var extender = Bot.GetMonstersInMainZone().Count < 5
                        ? cards.FirstOrDefault(c => c.IsCode(Lapi, Carol)) : null;
                    if (_starsOnTop && extender != null)
                    {
                        _cityReturnToTop = true;
                        return new[] { extender };
                    }
                    var card = cards.OrderByDescending(DrawPriority).First();
                    _cityReturnToTop = !_starsOnTop && DrawSummons.Contains(card.Id);
                    return new[] { _cityReturnToTop ? card : LeastValuableHand(cards) };
                }
                var hand = cards.Where(c => c.Location == CardLocation.Hand).ToList();
                if (hand.Count > 0) return new[] { LeastValuableHand(hand) };
            }
            if (hint == HintMsg.ToDeck && cards.All(c => c.Controller == 1))
                return cards.OrderByDescending(c => c.IsFloodgate()).ThenByDescending(c => c.GetDefensePower()).Take(min).ToList();
            if (hint == HintMsg.RemoveXyz && Card != null && Card.IsCode(Jackpot))
                return cards.Take(Math.Min(max, Math.Max(min, Enemy.GetFieldCount()))).ToList();
            if (hint == HintMsg.SpSummon && cards.All(c => c.Location == CardLocation.Extra))
            {
                int preferred = ExtraZoneFree() ? NoMoreBets : Jackpot;
                return cards.OrderByDescending(c => c.IsCode(preferred))
                    .ThenByDescending(c => c.IsCode(Jackpot)).Take(min).ToList();
            }
            return base.OnSelectCard(cards, min, max, hint, cancelable);
        }

        private ClientCard LeastValuableHand(IEnumerable<ClientCard> cards) =>
            cards.OrderByDescending(c => Bot.Hand.Count(h => h.IsCode(c.Id)) > 1)
                .ThenByDescending(c => c.IsCode(City, Brilliance)).ThenBy(c => DrawPriority(c)).First();

        public override int OnSelectPlace(int cardId, int player, CardLocation location, int available)
        {
            if (player == 0 && location == CardLocation.MonsterZone)
            {
                int preferred = available & (cardId == NoMoreBets ? Zones.ExtraMonsterZones : Zones.MainMonsterZones);
                if (preferred != 0) return preferred;
            }
            return base.OnSelectPlace(cardId, player, location, available);
        }

        public override bool OnSelectYesNo(int desc)
        {
            if (desc == Util.GetStringId(Brilliance, 2))
                return Bot.Deck.Count < 5 || !Bot.HasInGraveyard(Stars);
            return base.OnSelectYesNo(desc);
        }

        public override CardPosition OnSelectPosition(int cardId, IList<CardPosition> positions)
        {
            if (cardId == _CardId.NibiruThePrimalBeing + 1 && positions.Contains(CardPosition.FaceUpDefence))
                return CardPosition.FaceUpDefence;
            var card = NamedCard.Get(cardId);
            if (card != null && card.Attack <= card.Defense && positions.Contains(CardPosition.FaceUpDefence))
            {
                var enemies = Enemy.GetMonsters();
                if (Duel.Player == 1 && (cardId == Jackpot || enemies.Any(c => c.IsAttack() && c.Attack > card.Attack)))
                    return CardPosition.FaceUpDefence;
                if (Duel.Player == 0 && Duel.Phase == DuelPhase.Main1 && cardId == Lapi && enemies.Count > 0 &&
                    enemies.All(c => c.IsFaceup() && c.GetDefensePower() > card.Attack))
                    return CardPosition.FaceUpDefence;
            }
            if (Duel.Player == 0 && (Duel.Phase == DuelPhase.Main2 || Duel.Turn == 1 && Duel.Phase == DuelPhase.Main1))
            {
                if (card != null && (card.Attack < 2000 || card.Attack <= card.Defense) && positions.Contains(CardPosition.FaceUpDefence))
                    return CardPosition.FaceUpDefence;
            }
            return base.OnSelectPosition(cardId, positions);
        }
    }
}
