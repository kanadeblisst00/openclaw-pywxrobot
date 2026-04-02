## 项目介绍

使用`https://github.com/kanadeblisst00/pywxrobot4`项目将微信群聊对接到openclaw

更详细的介绍请看：[写一个能在微信群聊使用的龙虾(openclaw)bot](https://mp.weixin.qq.com/s/Zm048nOKHt7XadMErPMplQ)

#### 使用说明

按照pywxrobot4项目中的教程，登录微信后打开`龙虾群聊bot.exe`, 然后在龙虾安装channel插件

```
# 下载插件
git clone https://github.com/kanadeblisst00/openclaw-pywxrobot
# 安装插件
openclaw plugins install openclaw-pywxrobot
# 配置插件，IP和端口填龙虾群聊bot.exe运行的机器上的IP和监听的端口
openclaw config set channels.pywxrobot.sendApiBaseUrl "http://192.168.31.22:23235"
# 重启网关
openclaw gateway restart
```

然后在`龙虾群聊bot`菜单栏里配置Webhook地址，后面的`/pywxrobot/inbound`是固定的，IP和端口填龙虾部署的IP和网关端口，然后选择群聊和白名单列表，用其他微信发下消息看看。