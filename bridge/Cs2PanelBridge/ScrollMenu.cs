using System.Text;
using CounterStrikeSharp.API;
using CounterStrikeSharp.API.Core;
using CounterStrikeSharp.API.Modules.Memory;
using CounterStrikeSharp.API.Modules.Utils;

namespace Cs2PanelBridge;

/// <summary>A menu page: a title and the things to pick.</summary>
public class PanelMenu
{
    public PanelMenu(string title) => Title = title;
    public string Title { get; }
    public List<(string Label, Action<CCSPlayerController> OnPick)> Items { get; } = new();
    public void Add(string label, Action<CCSPlayerController> onPick) => Items.Add((label, onPick));
}

/// <summary>
/// The scrolling in-game menu (like SimpleAdmin's): shown in the middle of the screen, W/S to move,
/// E to pick, R to go back (or close at the top). The player stands still while it's open.
/// Labels and titles are HTML (escape names with Html()).
/// </summary>
public partial class Cs2PanelBridge
{
    private const int VisibleItems = 6;
    private static readonly TimeSpan MenuIdle = TimeSpan.FromSeconds(60);

    private sealed class MenuState
    {
        public readonly List<(PanelMenu Menu, int Selected)> Stack = new();
        public PlayerButtons LastButtons;
        public DateTime LastInput = DateTime.UtcNow;
        public bool Frozen;
    }

    private readonly Dictionary<ulong, MenuState> _menus = new();
    private bool _menuTickRegistered;

    private void OpenMenu(CCSPlayerController player, PanelMenu menu)
    {
        if (!player.IsValid) return;
        if (!_menuTickRegistered)
        {
            RegisterListener<Listeners.OnTick>(MenuTick);
            _menuTickRegistered = true;
        }
        if (!_menus.TryGetValue(player.SteamID, out var state))
        {
            // Buttons held when it opens (E from a bind, say) don't count as a press.
            state = new MenuState { LastButtons = player.Buttons };
            _menus[player.SteamID] = state;
        }
        state.Stack.Add((menu, 0));
        state.LastInput = DateTime.UtcNow;
        Freeze(player, state, true);
    }

    /// <summary>One page back; closes the menu at the top.</summary>
    private void BackMenu(CCSPlayerController player)
    {
        if (!_menus.TryGetValue(player.SteamID, out var state)) return;
        state.Stack.RemoveAt(state.Stack.Count - 1);
        if (state.Stack.Count == 0) CloseMenu(player);
    }

    private void CloseMenu(CCSPlayerController player)
    {
        if (!_menus.Remove(player.SteamID, out var state)) return;
        Freeze(player, state, false);
        if (player.IsValid) player.PrintToCenterHtml(" ");
    }

    private static void Freeze(CCSPlayerController player, MenuState state, bool on)
    {
        if (state.Frozen == on || !player.IsValid) return;
        var pawn = player.PlayerPawn.Value;
        if (on && (!player.PawnIsAlive || pawn == null || pawn.MoveType != MoveType_t.MOVETYPE_WALK)) return;
        state.Frozen = on;
        if (pawn == null || !pawn.IsValid) return;
        pawn.MoveType = on ? MoveType_t.MOVETYPE_OBSOLETE : MoveType_t.MOVETYPE_WALK;
        Schema.SetSchemaValue(pawn.Handle, "CBaseEntity", "m_nActualMoveType", on ? 1 : 2);
        Utilities.SetStateChanged(pawn, "CBaseEntity", "m_MoveType");
    }

    private void MenuTick()
    {
        if (_menus.Count == 0) return;
        foreach (var (steamId, state) in _menus.ToList())
        {
            var player = Utilities.GetPlayerFromSteamId(steamId);
            if (player is not { IsValid: true } || state.Stack.Count == 0)
            {
                _menus.Remove(steamId);
                continue;
            }
            if (DateTime.UtcNow - state.LastInput > MenuIdle)
            {
                CloseMenu(player);
                continue;
            }
            // Died or respawned while it was open: freeze (again) only while alive.
            if (state.Frozen && !player.PawnIsAlive) state.Frozen = false;

            var buttons = player.Buttons;
            var pressed = buttons & ~state.LastButtons;
            state.LastButtons = buttons;
            var (menu, selected) = state.Stack[^1];
            var count = menu.Items.Count;
            if (pressed != 0) state.LastInput = DateTime.UtcNow;

            if ((pressed & PlayerButtons.Forward) != 0 && count > 0) selected = (selected - 1 + count) % count;
            else if ((pressed & PlayerButtons.Back) != 0 && count > 0) selected = (selected + 1) % count;
            state.Stack[^1] = (menu, selected);

            if ((pressed & PlayerButtons.Reload) != 0)
            {
                BackMenu(player);
                if (!_menus.ContainsKey(steamId)) continue;
            }
            else if ((pressed & PlayerButtons.Use) != 0 && count > 0)
            {
                var item = menu.Items[selected];
                item.OnPick(player);
                // The pick may have opened another page, gone back or closed the menu.
                if (!_menus.ContainsKey(steamId)) continue;
            }

            if (_menus.TryGetValue(steamId, out var now) && now.Stack.Count > 0) player.PrintToCenterHtml(Render(now.Stack[^1].Menu, now.Stack[^1].Selected, now.Stack.Count > 1));
        }
    }

    private static string Render(PanelMenu menu, int selected, bool canGoBack)
    {
        var sb = new StringBuilder();
        sb.Append($"<font color='#ffd34d' class='fontSize-m'>{menu.Title}</font><br>");
        var count = menu.Items.Count;
        var start = Math.Clamp(selected - VisibleItems / 2, 0, Math.Max(0, count - VisibleItems));
        var end = Math.Min(count, start + VisibleItems);
        if (start > 0) sb.Append("<font color='#888888'>▲</font><br>");
        for (var i = start; i < end; i++)
        {
            sb.Append(i == selected
                ? $"<font color='#7cd4ff'>▶ {menu.Items[i].Label}</font><br>"
                : $"<font color='#dddddd'>{menu.Items[i].Label}</font><br>");
        }
        if (end < count) sb.Append("<font color='#888888'>▼</font><br>");
        sb.Append($"<font color='#888888' class='fontSize-s'>W/S move · E pick · R {(canGoBack ? "back" : "close")}</font>");
        return sb.ToString();
    }
}
