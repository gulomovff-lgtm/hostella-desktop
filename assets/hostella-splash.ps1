# Заставка Hostella при установке и обновлении (13.11.2026).
# Вместо серого окна установщика — своё окно: большой логотип, крупная
# надпись, плавно сменяющиеся подписи этапов и мягкая зелёная полоса.
# Стиль «Мята» (07.12.2026): мятный фон, зелёный #1f8a5b, логотип неподвижен.
#   -Mode install — первая установка: прячет окно установщика (-WatchPid),
#                   гаснет, когда установщик закончил.
#   -Mode update  — обновление: держится, пока молча ставится новая версия,
#                   гаснет, когда Hostella открылась заново (или через 3 мин).
param(
  [string]$Mode = 'install',
  [int]$WatchPid = 0,
  [string]$Logo = '',
  [string]$Version = '',
  [string]$Snapshot = '',   # проверка: кадр в PNG без показа окна
  [double]$At = 1.5
)
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

public class HostellaSplash : Form {
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  delegate bool EnumProc(IntPtr h, IntPtr l);

  readonly string mode; readonly int watchPid; readonly string version;
  readonly Image logo; readonly string[] lines;
  readonly Timer timer = new Timer();
  readonly DateTime started = DateTime.Now;
  int lineIdx = 0; double lineAt = 0; double t = 0; bool closing = false; double closeAt = 0;
  bool sawNew = false;
  bool sawSetup = false;
  double lastHide = -1, lastCheck = -1;

  static readonly Color Ink = Color.FromArgb(22, 48, 42);       // текст #16302a
  static readonly Color Muted = Color.FromArgb(77, 107, 98);    // #4d6b62
  static readonly Color Soft = Color.FromArgb(93, 122, 113);    // #5d7a71
  static readonly Color Track = Color.FromArgb(200, 228, 212);  // дорожка, мятная
  static readonly Color Green = Color.FromArgb(31, 138, 91);    // #1f8a5b
  static readonly Color Mint = Color.FromArgb(127, 220, 174);   // #7fdcae
  static readonly Color Page = Color.FromArgb(228, 239, 232);   // фон #e4efe8

  public HostellaSplash(string mode, int watchPid, string logoPath, string version) {
    this.mode = mode; this.watchPid = watchPid; this.version = version;
    try { if (!string.IsNullOrEmpty(logoPath)) logo = Image.FromStream(new System.IO.MemoryStream(System.IO.File.ReadAllBytes(logoPath))); } catch { }
    lines = mode != "install"
      ? new[] { "Обновляем кассы…", "Переносим настройки…", "Обновляем шахматку номеров…", "Проверяем e-mehmon и кадастр…", "Готовим отчёты…", "Запускаем новую версию…" }
      : new[] { "Распаковываем Hostella…", "Готовим шахматку номеров…", "Настраиваем кассу…", "Подключаем e-mehmon…", "Настраиваем кадастр…", "Создаём ярлык на рабочем столе…", "Почти готово…" };
    Text = "Hostella";
    FormBorderStyle = FormBorderStyle.None;
    StartPosition = FormStartPosition.CenterScreen;
    Size = new Size(640, 360);
    BackColor = Page;
    ShowInTaskbar = true;
    TopMost = true;
    Opacity = 0;
    DoubleBuffered = true;
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
    try { Icon = Icon.ExtractAssociatedIcon(Process.GetCurrentProcess().MainModule.FileName); } catch { }
    using (var p = Rounded(new Rectangle(0, 0, Width, Height), 26)) Region = new Region(p);
    timer.Interval = 16;
    timer.Tick += Tick;
    timer.Start();
  }

  static GraphicsPath Rounded(Rectangle r, int rad) {
    var p = new GraphicsPath(); int d = rad * 2;
    p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
    p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
    p.CloseFigure(); return p;
  }
  static void Blob(Graphics g, int x, int y, int d, Color c) {
    using (var path = new GraphicsPath()) {
      path.AddEllipse(x, y, d, d);
      using (var pb = new PathGradientBrush(path)) {
        pb.CenterColor = c; pb.SurroundColors = new[] { Color.FromArgb(0, c) };
        g.FillEllipse(pb, x, y, d, d);
      }
    }
  }

  static double Ease(double k) { k = Math.Max(0, Math.Min(1, k)); return 1 - Math.Pow(1 - k, 3); }

  void Tick(object s, EventArgs e) {
    t = (DateTime.Now - started).TotalSeconds;
    if (!closing) Opacity = Ease(t / 0.45);
    else { double k = (t - closeAt) / 0.4; Opacity = 1 - Ease(k); if (k >= 1) { timer.Stop(); Close(); return; } }
    if (t - lineAt > 2.2 && lineIdx < lines.Length - 1) { lineIdx++; lineAt = t; }
    // Окно стандартного установщика — прячем, своё уже на экране
    if (mode == "install" && watchPid > 0 && t - lastHide > 0.15) { lastHide = t; HideInstaller(); }
    if (!closing && t - lastCheck > 0.4) { lastCheck = t; if (Done()) { closing = true; closeAt = t; } }
    Invalidate();
  }

  void HideInstaller() {
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == (uint)watchPid && IsWindowVisible(h)) ShowWindow(h, 0);
      return true;
    }, IntPtr.Zero);
  }

  bool Done() {
    if (t > 180) return true;
    if (mode == "install") {
      if (watchPid <= 0) return t > 8;
      try { Process.GetProcessById(watchPid); return false; } catch { return t > 1.5; }
    }
    if (mode == "update-quit") {
      bool running = false;
      foreach (var p in Process.GetProcesses()) {
        try { var n = p.ProcessName; if (n.StartsWith("Hostella-Setup") || n.StartsWith("Hostella Setup") || n == "installer") { running = true; break; } } catch { }
      }
      if (running) sawSetup = true;
      return sawSetup ? !running : t > 15;
    }
    // update: новая Hostella запущена после заставки и показала окно
    foreach (var p in Process.GetProcessesByName("Hostella")) {
      try {
        if (p.StartTime > started.AddSeconds(2) && p.MainWindowHandle != IntPtr.Zero) { if (sawNew) return true; sawNew = true; }
      } catch { }
    }
    return false;
  }

  // Кадр в картинку на момент at секунд (для проверки вида, окно не показывается)
  public void Snapshot(string path, double at) {
    timer.Stop(); t = at; lineIdx = Math.Min(lines.Length - 1, (int)(at / 2.2)); lineAt = lineIdx * 2.2;
    CreateControl();
    using (var bmp = new Bitmap(Width, Height)) {
      using (var g = Graphics.FromImage(bmp)) { g.Clear(Page); OnPaint(new PaintEventArgs(g, new Rectangle(0, 0, Width, Height))); }
      bmp.Save(path, System.Drawing.Imaging.ImageFormat.Png);
    }
  }

  // Стекло как в программе: белый полупрозрачный слой, белая кромка, блик сверху, мягкая тень
  static void Glass(Graphics g, Rectangle r, int rad, int alphaTop, int alphaBottom) {
    for (int i = 6; i >= 1; i--) {
      var sh = new Rectangle(r.X - i + 2, r.Y - i + 8, r.Width + i * 2 - 4, r.Height + i * 2 - 4);
      using (var p = Rounded(sh, rad + i)) using (var b = new SolidBrush(Color.FromArgb(5, 20, 70, 50))) g.FillPath(b, p);
    }
    using (var p = Rounded(r, rad)) {
      using (var b = new LinearGradientBrush(r, Color.FromArgb(alphaTop, 255, 255, 255), Color.FromArgb(alphaBottom, 255, 255, 255), LinearGradientMode.Vertical)) g.FillPath(b, p);
      using (var pen = new Pen(Color.FromArgb(190, 255, 255, 255), 1.2f)) g.DrawPath(pen, p);
    }
    var hi = new Rectangle(r.X + rad, r.Y + 1, r.Width - rad * 2, 1);
    using (var b = new LinearGradientBrush(new Rectangle(hi.X, hi.Y, hi.Width, 2), Color.FromArgb(0, 255, 255, 255), Color.FromArgb(240, 255, 255, 255), LinearGradientMode.Horizontal)) {
      var cb = new ColorBlend(3); cb.Colors = new[] { Color.FromArgb(0, 255, 255, 255), Color.FromArgb(240, 255, 255, 255), Color.FromArgb(0, 255, 255, 255) }; cb.Positions = new[] { 0f, .5f, 1f };
      b.InterpolationColors = cb; g.FillRectangle(b, hi);
    }
  }

  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics;
    g.SmoothingMode = SmoothingMode.AntiAlias;
    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
    g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
    int W = ClientSize.Width, H = ClientSize.Height;

    // Фон «Мята» — как фон программы: светлый мятный градиент и цветные пятна
    using (var bg = new LinearGradientBrush(new Rectangle(0, 0, W, H), Color.FromArgb(234, 244, 238), Color.FromArgb(220, 235, 226), LinearGradientMode.Vertical))
      g.FillRectangle(bg, 0, 0, W, H);
    Blob(g, -120, -140, 420, Color.FromArgb(120, 64, 170, 120));
    Blob(g, W - 260, -160, 400, Color.FromArgb(95, 40, 140, 150));
    Blob(g, W - 330, H - 210, 460, Color.FromArgb(120, 170, 220, 140));
    Blob(g, -80, H - 220, 340, Color.FromArgb(80, 120, 200, 170));

    // Стеклянная карточка
    var card = new Rectangle(40, 40, W - 80, H - 96);
    Glass(g, card, 24, 120, 70);

    // Логотип — неподвижный (владелец 07.12.2026)
    int ls = 112;
    var lr = new Rectangle(card.X + 34, card.Y + (card.Height - ls) / 2, ls, ls);
    if (logo != null) g.DrawImage(logo, new Rectangle(lr.X, lr.Y, ls, (int)(ls * logo.Height / (double)logo.Width)));

    int tx = lr.Right + 30, tw = card.Right - 34 - tx;
    var left = new StringFormat { Alignment = StringAlignment.Near, LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap };

    // Ярлык-пилюля с версией (стекло)
    string chip = mode != "install" ? "ОБНОВЛЕНИЕ" + (string.IsNullOrEmpty(version) ? "" : "  ·  " + version) : "УСТАНОВКА";
    using (var f = new Font("Segoe UI Semibold", 8f)) {
      var sz = g.MeasureString(chip, f);
      var cr = new Rectangle(tx, card.Y + 66, (int)sz.Width + 22, 24);
      using (var p = Rounded(cr, 12)) {
        using (var b = new SolidBrush(Color.FromArgb(36, 31, 138, 91))) g.FillPath(b, p);
        using (var pen = new Pen(Color.FromArgb(110, 31, 138, 91))) g.DrawPath(pen, p);
      }
      using (var b = new SolidBrush(Green)) g.DrawString(chip, f, b, new RectangleF(cr.X + 11, cr.Y, cr.Width, cr.Height), left);
    }

    string title = mode != "install" ? "Обновляем Hostella" : "Устанавливаем Hostella";
    using (var f = new Font("Segoe UI Semibold", 19f))
    using (var b = new SolidBrush(Color.FromArgb((int)(255 * Ease((t - 0.1) / 0.5)), Ink)))
      g.DrawString(title, f, b, new RectangleF(tx, card.Y + 98, tw, 40), left);

    // Подписи этапов: плавная смена — уходит вверх, приходит снизу
    double k = Ease((t - lineAt) / 0.45);
    float ly = card.Y + 140;
    using (var f = new Font("Segoe UI", 11f)) {
      if (lineIdx > 0 && k < 1)
        using (var b = new SolidBrush(Color.FromArgb((int)(255 * (1 - k)), Muted)))
          g.DrawString(lines[lineIdx - 1], f, b, new RectangleF(tx, ly - (float)(k * 10), tw, 26), left);
      using (var b = new SolidBrush(Color.FromArgb((int)(255 * k), Muted)))
        g.DrawString(lines[lineIdx], f, b, new RectangleF(tx, ly + (float)((1 - k) * 10), tw, 26), left);
    }

    // Полоса: стеклянная дорожка и бегущий зелёный отрезок
    int bx = tx, bw = tw, by = card.Y + 186, bh = 8;
    var track = new Rectangle(bx, by, bw, bh);
    using (var p = Rounded(track, 4)) {
      using (var b = new SolidBrush(Color.FromArgb(110, 255, 255, 255))) g.FillPath(b, p);
      using (var pen = new Pen(Color.FromArgb(60, 22, 48, 42))) g.DrawPath(pen, p);
    }
    double cyc = (t * 0.5) % 1.0;
    double a = Ease(cyc * 1.25), z = Ease(Math.Max(0, cyc * 1.25 - 0.3));
    int x1 = bx + (int)(z * bw), x2 = bx + (int)(a * bw);
    if (x2 - x1 > 4) {
      var seg = new Rectangle(x1, by, x2 - x1, bh);
      using (var lg = new LinearGradientBrush(new Rectangle(seg.X - 1, seg.Y, seg.Width + 2, seg.Height), Mint, Green, LinearGradientMode.Horizontal))
      using (var p = Rounded(seg, 4)) g.FillPath(lg, p);
    }

    var center = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
    using (var f = new Font("Segoe UI", 8.5f))
    using (var b = new SolidBrush(Soft))
      g.DrawString("Hostella  ·  система управления хостелом", f, b, new RectangleF(0, H - 46, W, 20), center);
  }
}
'@
if ($Snapshot) { (New-Object HostellaSplash($Mode, $WatchPid, $Logo, $Version)).Snapshot($Snapshot, $At); return }
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Application]::Run((New-Object HostellaSplash($Mode, $WatchPid, $Logo, $Version)))
