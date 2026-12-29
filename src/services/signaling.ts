import mqtt, {MqttClient} from 'mqtt';
import {DevLogCategory, DevLogLevel} from '../types';

export interface SignalEnvelope {
  packetId: string;
  topic: string;
  from: string;
  to: string;
  type: 'hello' | 'offer' | 'answer' | 'ice' | 'bye';
  nonce: string;
  spkiB64?: string;
  signature?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  sentAt: number;
}

const PUBLIC_MQTT_BROKERS = [
  {name: 'EMQX Public', url: 'wss://broker.emqx.io:8084/mqtt'},
  {name: 'HiveMQ Public', url: 'wss://broker.hivemq.com:8884/mqtt'},
];

const LOCAL_CHANNEL_NAME = 'directlink_local_signal_v1';

type LogFn = (level: DevLogLevel, category: DevLogCategory, message: string) => void;
type MessageHandler = (envelope: SignalEnvelope) => void;

export class SignalingTransport {
  private client: MqttClient | null = null;
  private localChannel: BroadcastChannel | null = null;
  private brokerIndex = 0;
  private inboxTopic: string | null = null;
  private activeTopic: string | null = null;
  private seenPacketIds = new Set<string>();
  private onMessage: MessageHandler;
  private log: LogFn;
  private destroyed = false;
  private failoverTimer: number | null = null;
  private mqttConnected = false;

  constructor(onMessage: MessageHandler, log: LogFn) {
    this.onMessage = onMessage;
    this.log = log;
    this.initLocalChannel();
    this.connectBroker(0);
    window.addEventListener('online', this.handleWindowOnline);
  }

  private handleWindowOnline = () => {
    if (this.destroyed) return;
    this.log('info', 'MQTT', '检测到网络恢复，尝试重连信令通道');
    if (!this.mqttConnected) {
      this.connectBroker(this.brokerIndex);
    }
  };

  private isSubscribedTopic(topic: string): boolean {
    return topic === this.activeTopic || topic === this.inboxTopic;
  }

  private initLocalChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.localChannel = new BroadcastChannel(LOCAL_CHANNEL_NAME);
      this.localChannel.onmessage = (evt) => {
        const msg = evt.data as {channelTopic?: string; envelope?: SignalEnvelope} | undefined;
        if (msg?.envelope && msg.channelTopic && this.isSubscribedTopic(msg.channelTopic)) {
          this.dispatchIncoming(msg.envelope);
        }
      };
    } catch {
      this.localChannel = null;
    }
  }

  private subscribeTopicOnMqtt(topic: string, label: string) {
    if (!this.client || !this.mqttConnected) return;
    this.client.subscribe(topic, {qos: 0}, (err) => {
      if (err) {
        this.log('warn', 'MQTT', `订阅${label}失败: ${err.message}`);
      } else {
        this.log('info', 'MQTT', `已订阅${label}: ${topic}`);
      }
    });
  }

  private connectBroker(index: number) {
    if (this.destroyed) return;
    this.clearFailoverTimer();

    if (this.client) {
      try {
        this.client.end(true);
      } catch {
        // ignore
      }
      this.client = null;
    }

    this.brokerIndex = index % PUBLIC_MQTT_BROKERS.length;
    const broker = PUBLIC_MQTT_BROKERS[this.brokerIndex];
    const clientId = `dl_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;

    this.log('info', 'MQTT', `正在连接公共信令节点: ${broker.name} (${broker.url})`);

    try {
      const client = mqtt.connect(broker.url, {
        clientId,
        clean: true,
        connectTimeout: 7000,
        reconnectPeriod: 4000,
        keepalive: 30,
      });
      this.client = client;

      this.failoverTimer = window.setTimeout(() => {
        if (!this.mqttConnected && !this.destroyed) {
          this.log('warn', 'MQTT', `${broker.name} 响应超时，切换备用公共信令节点`);
          this.connectBroker(this.brokerIndex + 1);
        }
      }, 6500);

      client.on('connect', () => {
        if (this.destroyed || this.client !== client) return;
        this.mqttConnected = true;
        this.clearFailoverTimer();
        this.log('success', 'MQTT', `公共信令已连接: ${broker.name}`);
        if (this.inboxTopic) {
          this.subscribeTopicOnMqtt(this.inboxTopic, '本机监听主题');
        }
        if (this.activeTopic) {
          this.subscribeTopicOnMqtt(this.activeTopic, '会话哈希主题');
        }
      });

      client.on('reconnect', () => {
        if (this.destroyed || this.client !== client) return;
        this.mqttConnected = false;
        this.log('info', 'MQTT', `信令连接中断，正在自动重连 ${broker.name}`);
      });

      client.on('offline', () => {
        if (this.destroyed || this.client !== client) return;
        this.mqttConnected = false;
      });

      client.on('error', (err) => {
        if (this.destroyed || this.client !== client) return;
        this.log('warn', 'MQTT', `${broker.name} 通信异常: ${err.message}`);
      });

      client.on('message', (topic, payload) => {
        if (this.destroyed || !this.isSubscribedTopic(topic)) return;
        try {
          const parsed = JSON.parse(payload.toString()) as SignalEnvelope;
          this.dispatchIncoming(parsed);
        } catch {
          // Ignore malformed third-party packets on public topic
        }
      });
    } catch (err) {
      this.log(
        'error',
        'MQTT',
        `初始化 MQTT 客户端失败: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private clearFailoverTimer() {
    if (this.failoverTimer !== null) {
      window.clearTimeout(this.failoverTimer);
      this.failoverTimer = null;
    }
  }

  private dispatchIncoming(envelope: SignalEnvelope) {
    if (!envelope?.packetId) return;
    if (this.seenPacketIds.has(envelope.packetId)) return;
    this.seenPacketIds.add(envelope.packetId);
    if (this.seenPacketIds.size > 600) {
      const first = this.seenPacketIds.values().next().value;
      if (first) this.seenPacketIds.delete(first);
    }
    this.onMessage(envelope);
  }

  /**
   * Permanent listener on this device's own API-key inbox topic so callers
   * only need to enter this device's key to initiate a P2P handshake.
   */
  public setInboxTopic(topic: string) {
    if (this.inboxTopic === topic) return;
    if (this.inboxTopic && this.client && this.mqttConnected) {
      this.client.unsubscribe(this.inboxTopic);
    }
    this.inboxTopic = topic;
    if (this.client && this.mqttConnected) {
      this.subscribeTopicOnMqtt(topic, '本机监听主题');
    }
  }

  public subscribe(topic: string) {
    if (this.activeTopic === topic) return;
    if (this.activeTopic && this.client && this.mqttConnected) {
      this.client.unsubscribe(this.activeTopic);
    }
    this.activeTopic = topic;
    if (this.client && this.mqttConnected) {
      this.subscribeTopicOnMqtt(topic, '会话哈希主题');
    }
  }

  public unsubscribe() {
    if (this.activeTopic && this.client && this.mqttConnected) {
      this.client.unsubscribe(this.activeTopic);
    }
    this.activeTopic = null;
  }

  public publish(envelope: SignalEnvelope, extraTopics: string[] = []) {
    this.seenPacketIds.add(envelope.packetId);
    const targets = Array.from(new Set([envelope.topic, ...extraTopics].filter(Boolean)));
    const serialized = JSON.stringify(envelope);

    for (const channelTopic of targets) {
      if (this.localChannel) {
        try {
          this.localChannel.postMessage({channelTopic, envelope});
        } catch {
          // ignore
        }
      }
      if (this.client && this.mqttConnected) {
        try {
          this.client.publish(channelTopic, serialized, {qos: 0});
        } catch {
          // ignore transient publish error
        }
      }
    }
  }

  public destroy() {
    this.destroyed = true;
    this.clearFailoverTimer();
    window.removeEventListener('online', this.handleWindowOnline);
    if (this.localChannel) {
      this.localChannel.close();
      this.localChannel = null;
    }
    if (this.client) {
      try {
        this.client.end(true);
      } catch {
        // ignore
      }
      this.client = null;
    }
  }
}
