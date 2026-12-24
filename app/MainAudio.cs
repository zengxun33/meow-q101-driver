using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace StarbuffQ101Driver
{
    // Render endpoint only. PCM is consumed in memory on one MTA thread.
    [ComImport,Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMEnumerator {}
    [ComImport,Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IDevices {
        void EnumAudioEndpoints();
        void GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
    }
    [ComImport,Guid("D666063F-1587-4E43-81F1-B948E807363F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IDevice {
        void Activate(ref Guid iid, uint context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
        void OpenPropertyStore();
        void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }
    [ComImport,Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IPlayback {
        void Initialize(int mode,uint flags,long duration,long period,IntPtr format,IntPtr session);
        void GetBufferSize(); void GetStreamLatency(); void GetCurrentPadding(); void IsFormatSupported();
        void GetMixFormat(out IntPtr format);
        void GetDevicePeriod();
        void Start(); void Stop(); void Reset(); void SetEventHandle();
        void GetService(ref Guid id,[MarshalAs(UnmanagedType.IUnknown)] out object instance);
    }
    [ComImport,Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ILoopCapture {
        void GetBuffer(out IntPtr p,out uint frames,out uint flags,IntPtr position,IntPtr time);
        void ReleaseBuffer(uint frames);
        void GetNextPacketSize(out uint frames);
    }

    internal sealed class PlaybackLoop : IDisposable {
        IDevices devices;
        IPlayback client;
        ILoopCapture capture;
        string id;
        int bytes, channels, stride;
        bool floating, started;
        public int Rate { get; private set; }

        public PlaybackLoop() {
            IDevice endpoint=null;
            IntPtr format=IntPtr.Zero;
            try {
                devices=(IDevices)new MMEnumerator();
                devices.GetDefaultAudioEndpoint(0,0,out endpoint);
                endpoint.GetId(out id);
                object obj;
                Guid iid=typeof(IPlayback).GUID;
                endpoint.Activate(ref iid,23,IntPtr.Zero,out obj);
                client=(IPlayback)obj;
                client.GetMixFormat(out format);
                int tag=(ushort)Marshal.ReadInt16(format);
                channels=Marshal.ReadInt16(format,2);
                Rate=Marshal.ReadInt32(format,4);
                stride=Marshal.ReadInt16(format,12);
                bytes=Marshal.ReadInt16(format,14)/8;
                if (tag==0xfffe && Marshal.ReadInt16(format,16)>=22) tag=Marshal.ReadInt32(format,24);
                floating=tag==3;
                if ((floating ? bytes!=4 : tag!=1 || bytes<2 || bytes>4) ||
                    channels<1 || channels>32 || stride!=channels*bytes || Rate<8000 || Rate>384000)
                    throw new NotSupportedException("Audio mix format");
                client.Initialize(0,0x20000,1500000,0,format,IntPtr.Zero);
                iid=typeof(ILoopCapture).GUID;
                client.GetService(ref iid,out obj);
                capture=(ILoopCapture)obj;
                client.Start();
                started=true;
            } catch { Dispose(); throw; }
            finally {
                if (format!=IntPtr.Zero) Marshal.FreeCoTaskMem(format);
                Release(endpoint);
            }
        }
        public bool IsCurrent() {
            IDevice endpoint=null;
            try {
                devices.GetDefaultAudioEndpoint(0,0,out endpoint);
                string now;
                endpoint.GetId(out now);
                return now==id;
            } finally { Release(endpoint); }
        }
        public unsafe bool Pump(MusicAnalyzer analyzer) {
            bool got=false;
            for (int n=0; n<32; n++) {
                uint frames,flags;
                capture.GetNextPacketSize(out frames);
                if(frames==0) break;
                IntPtr p;
                capture.GetBuffer(out p,out frames,out flags,IntPtr.Zero,IntPtr.Zero);
                try {
                    bool silent=(flags & 2)!=0 || p==IntPtr.Zero;
                    for(int i=0;i<frames;i++) {
                        double sum=0;
                        if(!silent) {
                            byte* q=(byte*)p+i*stride;
                            for(int ch=0;ch<channels;ch++,q+=bytes) {
                                if(floating) sum+=*(float*)q;
                                else if(bytes==2) sum+=*(short*)q/32768.0;
                                else if(bytes==3) sum+=((q[0]<<8)|(q[1]<<16)|(q[2]<<24))/2147483648.0;
                                else sum+=*(int*)q/2147483648.0;
                            }
                        }
                        analyzer.Push(sum/channels);
                    }
                    got=true;
                } finally { capture.ReleaseBuffer(frames); }
            }
            return got;
        }
        static void Release(object o) { if(o!=null) try { Marshal.ReleaseComObject(o); } catch {} }
        public void Dispose() {
            if(started) try { client.Stop(); } catch {}
            started=false;
            Release(capture); Release(client); Release(devices);
            capture=null; client=null; devices=null;
        }
    }

    internal sealed class MusicAnalyzer {
        const int N=2048;
        readonly double[] samples=new double[N], window=new double[N], real=new double[N], imag=new double[N];
        readonly double[] envelope=new double[17];
        readonly int[] edges=new int[17];
        int cursor, count;
        double rms, peak, meanPower, meanBass, crest, quiet;
        public MusicAnalyzer(int rate) {
            for(int i=0;i<N;i++) window[i]=.5-.5*Math.Cos(2*Math.PI*i/(N-1));
            for(int b=0;b<=16;b++) {
                int end=(int)Math.Round(40*Math.Pow(400,b/16.0)*N/rate);
                edges[b]=Math.Min(N/2,Math.Max(b==0?1:edges[b-1]+1,end));
            }
        }
        public void Push(double v) {
            if(!(v>=-1.5 && v<=1.5)) v=0;
            samples[cursor]=v;
            cursor=(cursor+1)&(N-1);
            count++;
            rms+=v*v;
            peak=Math.Max(peak,Math.Abs(v));
        }
        void Transform() {
            for(int i=0,j=0;i<N;i++) {
                real[j]=window[i]*samples[(cursor+i)&(N-1)]; imag[j]=0;
                int bit=N>>1;
                while((j&bit)!=0) { j^=bit; bit>>=1; }
                j|=bit;
            }
            for(int m=2;m<=N;m*=2) {
                double wr=Math.Cos(2*Math.PI/m),wi=-Math.Sin(2*Math.PI/m);
                for(int k=0;k<N;k+=m) {
                    double r=1,t=0;
                    for(int a=k;a<k+m/2;a++) {
                        int b=a+m/2;
                        double x=r*real[b]-t*imag[b], y=r*imag[b]+t*real[b];
                        real[b]=real[a]-x; imag[b]=imag[a]-y;
                        real[a]+=x; imag[a]+=y;
                        double z=r*wr-t*wi;
                        t=t*wr+r*wi; r=z;
                    }
                }
            }
        }
        static double Level(double v) {
            return v<0.0007?0:Math.Min(1,Math.Max(0,(20*Math.Log10(v)+63)/54));
        }
        static double Accent(double signal,double recent) {
            double above=signal-1.08*recent;
            return Math.Min(1,Math.Max(0,above/Math.Max(.003,.85*recent)));
        }
        // One broadband envelope and sixteen logarithmic bands, bottom to top.
        public byte[] Tick(double elapsed,int speed) {
            bool active=count>0 && peak>.0007;
            quiet=active ? 0 : quiet+elapsed;
            if(active) Transform();
            double bass=0, release=Math.Exp(-elapsed/(active ? .195-.028*speed : .060));
            var data=new byte[17];
            for(int b=0;b<16;b++) {
                double power=0;
                if(active) for(int i=edges[b];i<edges[b+1];i++)
                    power+=real[i]*real[i]+imag[i]*imag[i];
                double magnitude=Math.Sqrt(power)*3.27/N;
                double strength=Level(magnitude);
                if(b<4) bass=Math.Max(bass,magnitude);
                envelope[b+1]=Math.Max(strength,envelope[b+1]*release);
                data[b+1]=(byte)Math.Round(96*envelope[b+1]);
            }
            // Compare uncompressed energy to the recent music level. A sustained
            // chord should settle to a dim base even for a loud master.
            double powerNow=active ? Math.Sqrt(rms/count)*.8+peak*.2 : 0;
            double loudness=Level(powerNow);
            double hit=Math.Max(Accent(powerNow,meanPower),.93*Accent(bass,meanBass));
            double mix=1-Math.Exp(-elapsed/.21);
            meanPower+=(powerNow-meanPower)*mix;
            meanBass+=(bass-meanBass)*mix;
            double floor=.13*loudness*loudness;
            double target=Math.Min(1,floor+hit*Math.Min(1,loudness*1.60));
            // The broadband envelope is only used by the global VIA fallback.
            crest=Math.Max(target,crest);
            double previous=envelope[0];
            envelope[0]=Math.Min(previous+elapsed*11,Math.Max(crest,previous*release));
            if(envelope[0]>=crest) crest=0;
            data[0]=(byte)Math.Round(254*envelope[0]);
            if(quiet>=.30) {
                crest=meanPower=meanBass=0;
                Array.Clear(envelope,0,envelope.Length);
                Array.Clear(data,0,data.Length);
            }
            if(count==0) Array.Clear(samples,0,N);
            count=0; rms=0; peak=0;
            return data;
        }
    }

    // A completed frame is shared by the local preview and the main LED transport.
    internal sealed class MusicFrame {
        public readonly byte Mode;
        public readonly byte[] Levels=new byte[17], Peaks=new byte[16];
        public MusicFrame(byte mode) { Mode=mode; }
        public bool IsDark() {
            for(int c=0;c<16;c++) if(Levels[c+1]!=0 || Peaks[c]!=0) return false;
            return true;
        }
    }

    internal sealed class MusicColumns {
        readonly double[] caps=new double[16], heights=new double[16], targets=new double[16];
        readonly long[] releaseAt=new long[16];
        long previous;
        double referencePeak;
        int mode;

        public MusicFrame Render(MusicSettings settings,byte[] raw,long now,bool holdBars) {
            var frame=new MusicFrame(settings.Mode);
            frame.Levels[0]=raw[0];
            int total=0, strongest=0;
            for(int i=1;i<=16;i++) {
                total+=raw[i];
                strongest=Math.Max(strongest,(int)raw[i]);
            }
            bool reset=mode!=settings.Mode || now-previous>300 || now<previous || total==0;
            if(reset) {
                Array.Clear(caps,0,16);
                Array.Clear(heights,0,16);
                Array.Clear(targets,0,16);
                Array.Clear(releaseAt,0,16);
            }
            mode=settings.Mode;
            long last=reset?now:previous;
            previous=now;
            if(total==0) return frame;
            // Suppress the common floor of dense music while preserving the
            // relative strengths of individual bands. 16 units = one LED row.
            double floor=5+total*.025;
            // Slowly recover gain between loud passages, not between beats.
            referencePeak=reset?strongest:Math.Max(strongest,referencePeak*Math.Exp(-(now-last)/1300.0));
            double gain=Math.Min(1.95,1.34+Math.Max(0,80-referencePeak)*.015);
            double fall=Math.Exp(-(now-last)/(190-22.0*settings.Speed));
            double rise=reset?32:Math.Min(44,(now-last)*.8);
            for(int col=0;col<16;col++) {
                int value=raw[col+1];
                if(mode==1) {
                    // Fold eight pairs around the gap between columns 7 and 8.
                    int distance=col<8 ? 7-col : col-8;
                    int bin=1+2*distance;
                    value=Math.Max(raw[bin],raw[bin+1]);
                    if(distance==0) value=Math.Max(value,(int)raw[3]);
                }
                double h=Math.Min(96,Math.Max(0,(value-floor)*gain));
                if(mode==1) {
                    // Track short hits separately in each mirrored pair.
                    targets[col]=Math.Max(targets[col],h);
                    heights[col]=Math.Max(heights[col]*fall,Math.Min(targets[col],heights[col]+rise));
                    if(heights[col]>=targets[col]) targets[col]=0;
                    frame.Levels[col+1]=(byte)Math.Round(heights[col]);
                    continue;
                }
                // Independent peak hold, then fall at a time-based rate. A
                // quiet column can retain a dot while other bands keep playing.
                if(h>=caps[col]) {
                    caps[col]=h;
                    releaseAt[col]=now+180;
                } else if(now>releaseAt[col]) {
                    long ms=now-Math.Max(last,releaseAt[col]);
                    caps[col]=Math.Max(h,caps[col]-ms*(.090+.026*settings.Speed));
                }
                if(holdBars) {
                    // Older 0.4.x only knows contiguous bar heights.
                    frame.Levels[col+1]=(byte)Math.Round(caps[col]);
                } else {
                    int quarters=(int)Math.Round(h/4);
                    frame.Levels[col+1]=(byte)(quarters*4);
                    int row=(int)Math.Round(caps[col]/16,MidpointRounding.AwayFromZero);
                    if(row>0 && row*4>quarters) frame.Peaks[col]=(byte)row;
                }
            }
            return frame;
        }
    }

    internal sealed class MusicSettings {
        public readonly byte Mode, Hue, Sat, Brightness, Speed;
        public readonly bool Rainbow;
        public MusicSettings(byte mode,byte h,byte s,byte b,byte v,bool rainbow=false) {
            Rainbow=rainbow;
            Mode=mode;Hue=h;Sat=s;Brightness=b;Speed=v;
        }
        public static MusicSettings Parse(string body) {
            if(!Regex.IsMatch(body,@"^\[\d{1,3}(,\d{1,3}){4}(?:,1)?\]$")) return null;
            string[] parts=body.Trim('[',']').Split(',');
            byte[] v=new byte[5];
            for(int i=0;i<v.Length;i++) if(!byte.TryParse(parts[i],out v[i])) return null;
            if(v[0]>2 || v[3]>9 || v[4]>4) return null;
            return new MusicSettings(v[0],v[1],v[2],v[3],v[4],parts.Length==6);
        }
        public string State() {
            return "["+Mode+","+Hue+","+Sat+","+Brightness+","+Speed+(Rainbow?",1]":"]");
        }
        public byte[] Packet(byte kind,MusicFrame frame) {
            var p=new byte[32];
            p[0]=7;p[1]=3;p[2]=4;p[3]=Hue;p[4]=Sat;p[5]=77;p[6]=65;p[7]=kind;
            if(kind==3) {
                for(int i=0;i<16;i++) p[9+i]=(byte)((frame.Peaks[i]<<5)|(frame.Levels[i+1]>>2));
            } else if(kind==2) Buffer.BlockCopy(frame.Levels,1,p,9,16);
            return p;
        }
        public static bool Acknowledged(byte[] r,byte kind) {
            return r!=null && r.Length==32 && r[0]==7 && r[1]==3 && r[2]==4 &&
                r[5]==77 && r[6]==65 && r[7]==kind && r[31]==166;
        }
    }

    internal sealed partial class NativeHidDaemon {
        volatile MusicSettings music;
        volatile MusicFrame display=new MusicFrame(0);
        readonly MusicColumns columns=new MusicColumns();
        volatile bool audioReady;
        Thread musicThread;
        MusicSettings configured;
        bool matrixStream, streamRainbow, peakStream;
        long nextHueAt, holdUntil;
        int savedEffect=-1,savedBri,savedHue,savedSat,savedSpeed,lastLevel=-1,missed;
        long retryAt;
        readonly Stopwatch audioClock=Stopwatch.StartNew();

        internal string MusicState() {
            var s=music;
            return s==null ? "null" : s.State();
        }
        internal string ReadMusic() {
            var snapshot=display;
            var levels=snapshot.Levels;
            var b=new StringBuilder("{\"levels\":[");
            for(int i=0;i<levels.Length;i++) { if(i!=0) b.Append(','); b.Append(levels[i]); }
            b.Append("],\"mode\":").Append(snapshot.Mode).Append(",\"peaks\":[");
            for(int i=0;i<16;i++) { if(i!=0) b.Append(','); b.Append(snapshot.Peaks[i]); }
            b.Append("],\"ready\":").Append(audioReady?"true":"false").Append('}');
            return b.ToString();
        }
        internal void SetMusic(MusicSettings next) {
            lock(ioLock) {
                if(disposed) return;
                if(next.Mode==0) { StopMusicLocked(true); return; }
                music=next;
                if(musicThread==null) {
                    musicThread=new Thread(MusicWorker);
                    musicThread.IsBackground=true;
                    musicThread.Name="Meow main lighting";
                    musicThread.SetApartmentState(ApartmentState.MTA);
                    musicThread.Start();
                }
            }
        }
        void ForgetMusicDevice() {
            configured=null; savedEffect=-1; matrixStream=peakStream=false; lastLevel=-1; missed=0;
        }
        void StopMusicLocked(bool restore) {
            music=null;
            audioReady=false;
            display=new MusicFrame(0);
            if(Connected && LinkAwake && savedEffect>=0) {
                // Keep the restoration snapshot even if a transport error closes the handle.
                int priorEffect=savedEffect;
                if(restore) {
                    ExchangeSingleLocked(MakePkt(7,3,2,(byte)priorEffect),120);
                    if(savedHue>=0 && savedSat>=0 && (priorEffect==6 || priorEffect==7 || priorEffect==17))
                        ExchangeSingleLocked(MakePkt(7,3,4,(byte)savedHue,(byte)savedSat),120);
                    ViaEffect=priorEffect;ViaHue=savedHue;ViaSat=savedSat;
                    if(rippleActive && priorEffect==12 && savedHue>=0 && savedSat>=0)
                        SelectRippleLocked(MakePkt(7,3,4,(byte)savedHue,(byte)savedSat,77,73));
                }
                if(!matrixStream && savedSpeed>=0 && savedSpeed<=4) {
                    ExchangeSingleLocked(MakePkt(7,3,3,(byte)savedSpeed),120);
                    ViaSpeedVal=savedSpeed;
                }
                if(savedBri>=0 && savedBri<=9) {
                    ExchangeSingleLocked(MakePkt(7,3,1,(byte)savedBri),120);
                    ViaBrightness=savedBri;
                }
            }
            ForgetMusicDevice();
        }
        void MusicWorker() {
            while(true) {
                lock(ioLock) {
                    if(music==null || disposed) { musicThread=null; return; }
                }
                try {
                    using(var source=new PlaybackLoop()) {
                        var analyzer=new MusicAnalyzer(source.Rate);
                        long last=audioClock.ElapsedMilliseconds, check=last;
                        audioReady=true;
                        while(music!=null) {
                            source.Pump(analyzer);
                            long now=audioClock.ElapsedMilliseconds;
                            if(now-check>=2000) {
                                check=now;
                                if(!source.IsCurrent()) break;
                            }
                            var s=music;
                            if(s==null) break;
                            if(now-last>=(ConnectionMode=="rf"?50:33)) {
                                byte[] frame=analyzer.Tick((now-last)*.001,s.Speed);
                                last=now;
                                PublishMusic(s,frame,now);
                            }
                            Thread.Sleep(9);
                        }
                    }
                } catch(Exception) {
                    // Silent endpoint or an unplugged headset must never leave a lit frame.
                    audioReady=false;
                    PublishMusic(music,new byte[17],audioClock.ElapsedMilliseconds);
                    for(int i=0;i<25 && music!=null;i++) Thread.Sleep(40);
                } finally { audioReady=false; }
            }
        }
        void PublishMusic(MusicSettings s,byte[] frame,long now) {
            if(s==null || music!=s) return;
            var rendered=columns.Render(s,frame,now,matrixStream && !peakStream);
            display=rendered;
            // Never queue frames behind key mapping, battery peek or a sleeping device.
            if(!Connected || !LinkAwake || now<retryAt || !Monitor.TryEnter(ioLock)) return;
            try {
                if(music!=s || !Connected || !LinkAwake || disposed || ViaVersion<=0) return;
                if(configured!=s) {
                    if(savedEffect<0) {
                        if(ViaEffect<0 || ViaEffect>18 || ViaBrightness<0) return;
                        savedEffect=ViaEffect;savedBri=ViaBrightness;savedHue=ViaHue;savedSat=ViaSat;savedSpeed=ViaSpeedVal;
                    }
                    if(configured==null) {
                        matrixStream=peakStream=false;
                        if(SideSupported && SideVersion=="3.1.105") {
                            if(!MusicWrite(MakePkt(7,3,2,7))) return;
                            var probe=ExchangeSingleLocked(s.Packet(0,null),180);
                            if(probe==null) { retryAt=now+800; return; }
                            matrixStream=MusicSettings.Acknowledged(probe,0);
                            peakStream=matrixStream && probe[30]==7;
                            if(matrixStream && !peakStream) {
                                rendered=columns.Render(s,frame,now,true);
                                display=rendered;
                            }
                        }
                        // On the old image the speed divider also clocks solid mode.
                        // Temporarily select its fastest refresh, restoring it on exit.
                        if(!matrixStream && !MusicWrite(MakePkt(7,3,2,6))) return;
                        if(!matrixStream && savedSpeed>=0 && !MusicWrite(MakePkt(7,3,3,4))) return;
                    }
                    streamRainbow=false;
                    nextHueAt=0;
                    if(s.Rainbow && matrixStream) {
                        // Only the new main LED handler acknowledges the multicolour request.
                        var r=ExchangeSingleLocked(MakePkt(7,3,4,0,255,77,82),150);
                        if(r==null) { retryAt=now+800; return; }
                        streamRainbow=r.Length==32 && r[0]==7 && r[1]==3 && r[2]==4 &&
                                      r[5]==77 && r[6]==82 && r[31]==167;
                    } else if(!MusicWrite(MakePkt(7,3,4,s.Hue,s.Sat))) return;
                    if(matrixStream && !MusicWrite(MakePkt(7,3,1,s.Brightness))) return;
                    configured=s;
                    holdUntil=0;
                    lastLevel=-1;
                }
                if(s.Rainbow && !streamRainbow && now>=nextHueAt && Array.Exists(frame,delegate(byte n){return n!=0;})) {
                    // Volatile hue only. Never save individual frames to flash.
                    byte hue=(byte)((now*(16+9*s.Speed)/1000)%255);
                    if(!MusicWrite(MakePkt(7,3,4,hue,255))) { configured=null; return; }
                    nextHueAt=now+(ConnectionMode=="rf"?160:125);
                }
                bool ok;
                if(matrixStream) {
                    bool dark=rendered.IsDark();
                    if(lastLevel==0 && dark) return;
                    byte kind=(byte)(s.Mode==2 && peakStream ? 3 : 2);
                    ok=MusicSettings.Acknowledged(ExchangeSingleLocked(s.Packet(kind,rendered),110),kind);
                    if(ok) lastLevel=dark?0:1;
                } else {
                    // 3.1.0 polls the solid renderer about once per 140 ms at
                    // speed 4. Keep short peaks across one refresh, never silence.
                    int level=LegacyLevel(s,frame);
                    if(level==lastLevel) return;
                    if(level<lastLevel && now<holdUntil && s.Brightness>0 &&
                       Array.Exists(frame,delegate(byte n){return n!=0;})) return;
                    ok=MusicWrite(MakePkt(7,3,1,(byte)level));
                    if(ok) {
                        if(level>lastLevel) holdUntil=now+145;
                        lastLevel=level;
                    }
                }
                if(ok) missed=0;
                else if(++missed>=2) { retryAt=now+1200; configured=null; }
            } catch(Exception) { retryAt=now+1200; configured=null; }
            finally { Monitor.Exit(ioLock); }
        }
        internal static int LegacyLevel(MusicSettings s,byte[] frame) {
            // The broadband transient drives both modes on a global-only board.
            // A quiet sustained spectrum cannot lift the whole keyboard to full.
            int intensity=frame[0];
            if(s.Mode==2) {
                int peak=0;
                for(int i=1;i<=16;i++) peak=Math.Max(peak,frame[i]);
                intensity=Math.Min(254,(intensity*9+peak*254/96)/10);
            }
            // Expand the useful range onto VIA's ten brightness steps.
            int contrast=Math.Max(0,Math.Min(200,intensity-32));
            return (contrast*s.Brightness+100)/200;
        }
        bool MusicWrite(byte[] p) {
            var r=ExchangeSingleLocked(p,150);
            if(r!=null && r[0]==7 && r[1]==3 && r[2]==p[2]) return true;
            retryAt=audioClock.ElapsedMilliseconds+800;
            return false;
        }
    }
}
