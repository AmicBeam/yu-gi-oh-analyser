using System.Linq;
using WindBot.Game;

namespace WindBot.Game.AI.Decks
{
    public enum AmazonessOpeningState
    {
        Pending,
        Checked,
        Active,
    }

    public static class AmazonessOpening
    {
        private const int Warchief = 50486289;
        private const int Fighter = 44618916;
        private const int CurseMaster = 70612015;
        private const int HarpieDance = 17101624;
        private const int Call = 57312333;
        private const int Reinforcement = 32807846;

        public static string MixedRoute(ClientCard[] starters, bool hasOgre, Duel duel, ref AmazonessOpeningState state)
        {
            if (state != AmazonessOpeningState.Pending)
                return "";

            state = AmazonessOpeningState.Checked;
            if (duel.Player != 0 || starters.Length < 2)
                return "";

            int[] codes = starters.Select(card => card.Id).Distinct().ToArray();
            int starter;
            if (codes.All(code => code == Call))
                starter = Call;
            else if (codes.All(code => code == Warchief))
                starter = Warchief;
            else if (codes.Length == 3 && codes.Contains(CurseMaster) && codes.Contains(Fighter) && codes.Contains(Call))
                starter = CurseMaster;
            else if (codes.Length == 2 && codes.Contains(Reinforcement) &&
                (codes.Contains(Fighter) || codes.Contains(HarpieDance)))
                starter = Reinforcement;
            else
                return "";

            state = AmazonessOpeningState.Active;
            return (hasOgre ? "opening:" : "opening-cherubini:") + starter;
        }

        public static void DropInterruptedRoute(Duel duel, ref string context, ref AmazonessOpeningState state, bool drawPressure)
        {
            if (state == AmazonessOpeningState.Active && duel.Turn == 1 &&
                (drawPressure || duel.GetCurrentSolvingChainInfo()?.ActivatePlayer == 0 && duel.IsCurrentSolvingChainNegated()))
            {
                context = "";
                state = AmazonessOpeningState.Checked;
            }
        }
    }
}
