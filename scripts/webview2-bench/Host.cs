using System;
using System.IO;
using System.Diagnostics;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class Host : Form {
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };
    protected override bool ShowWithoutActivation { get { return true; } }
    [STAThread] static void Main() {
        Application.EnableVisualStyles();
        Application.Run(new Host());
    }
    async Task Measure(CoreWebView2Environment env) {
        using(var log = new StreamWriter(Environment.GetEnvironmentVariable("RC_PROFILE") + ".csv")) {
            for (int i=0; i<8; ++i) {
                var ids = new HashSet<int>();
                ids.Add(Process.GetCurrentProcess().Id);
                foreach(var info in env.GetProcessInfos()) ids.Add(info.ProcessId);
                long ticks = 0, bytes = 0;
                foreach(var id in ids) {
                    try {
                        using(var p=Process.GetProcessById(id)) {
                            ticks += p.TotalProcessorTime.Ticks;
                            bytes += p.PrivateMemorySize64;
                        }
                    } catch(ArgumentException) {}
                }
                log.WriteLine("{0},{1},{2},{3}",DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),ticks,bytes,ids.Count);
                await Task.Delay(900);
            }
        }
    }
    Host() {
        ClientSize = new System.Drawing.Size(1120, 760);
        Text = "RelayClient UI benchmark";
        Controls.Add(view);
        Shown += async (sender, args) => {
            try {
                var env = await CoreWebView2Environment.CreateAsync(null, Environment.GetEnvironmentVariable("RC_PROFILE"));
                await view.EnsureCoreWebView2Async(env);
                var core = view.CoreWebView2;
                string url = new Uri(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ui", "index.html")).AbsoluteUri;
                core.NavigationStarting += (s,e) => { e.Cancel = e.Uri != url; };
                core.NewWindowRequested += (s,e) => { e.Handled = true; };
                core.DocumentTitleChanged += async (s,e) => {
                    Text = core.DocumentTitle;
                    if (Text == "RC_READY") await Measure(env);
                    if (Text == "RC_DONE" || Text == "RC_ERROR") BeginInvoke(new Action(Close));
                };
                core.Navigate(url);
            } catch (Exception ex) {
                Console.Error.WriteLine(ex);
                Environment.ExitCode = 1;
                Close();
            }
        };
    }
}
