import { describe, expect, it } from "vitest";
import { normalizePyWxRobotInboundTextMessage } from "./types.js";

describe("normalizePyWxRobotInboundTextMessage", () => {
  it("normalizes a group text message that uses sender as the room id", () => {
    const normalized = normalizePyWxRobotInboundTextMessage({
      local_type: "1",
      sender: "room-1@chatroom",
      recipient: "bot",
      room_sender: "user-a",
      msgid: 42,
      timestamp: 1_712_345_678,
      content: " hello ",
    });

    expect(normalized).toEqual({
      messageId: "42",
      roomId: "room-1@chatroom",
      senderId: "user-a",
      body: "hello",
      timestamp: 1_712_345_678_000,
      raw: {
        local_type: "1",
        sender: "room-1@chatroom",
        recipient: "bot",
        room_sender: "user-a",
        msgid: 42,
        timestamp: 1_712_345_678,
        content: " hello ",
      },
    });
  });

  it("normalizes a group text message that uses recipient as the room id", () => {
    const normalized = normalizePyWxRobotInboundTextMessage({
      local_type: 1,
      sender: "user-b",
      recipient: "room-2@chatroom",
      msgid: "abc",
      timestamp: 1_712_345_678_999,
      content: "ping",
    });

    expect(normalized?.roomId).toBe("room-2@chatroom");
    expect(normalized?.senderId).toBe("user-b");
    expect(normalized?.timestamp).toBe(1_712_345_678_999);
  });

  it("returns null for non-text or non-group messages", () => {
    expect(
      normalizePyWxRobotInboundTextMessage({
        local_type: "34",
        sender: "room-3@chatroom",
        content: "ignored",
      }),
    ).toBeNull();

    expect(
      normalizePyWxRobotInboundTextMessage({
        local_type: "1",
        sender: "user-c",
        recipient: "bot",
        content: "ignored",
      }),
    ).toBeNull();
  });
});
