import React, { useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import {
  filterCardRows,
  type CardAction,
  type ConversationalCard,
} from '../conversationalCardsCore';
import { Btn, C, F, Glass, Ionicons, Pill, S } from '../ui';

export function ConversationCardView({
  card,
  onAction,
}: {
  card: ConversationalCard;
  onAction?: (action: CardAction) => void;
}) {
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState(true);

  const visibleRows = useMemo(
    () => filterCardRows(card.rows ?? [], filter),
    [card.rows, filter],
  );

  return (
    <Glass style={{ padding: 14, gap: 10 }}>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[S.h2, { fontSize: 15 }]} numberOfLines={2}>{card.title}</Text>
          {card.subtitle ? <Text style={[S.dim, { fontSize: 12 }]}>{card.subtitle}</Text> : null}
        </View>
        {card.badge ? <Pill text={card.badge} color={C.cyan} /> : null}
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={C.dim} />
      </Pressable>

      {expanded ? (
        <View style={{ gap: 8 }}>
          {(card.rows?.length ?? 0) > 4 ? (
            <TextInput
              value={filter}
              onChangeText={setFilter}
              placeholder="Filter rows…"
              placeholderTextColor={C.faint}
              style={{
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: 10,
                paddingHorizontal: 10,
                paddingVertical: 6,
                color: C.text,
                fontFamily: F.regular,
                fontSize: 13,
              }}
            />
          ) : null}

          {card.columns?.length && visibleRows.length ? (
            <View style={{ flexDirection: 'row', paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: C.line }}>
              {card.columns.map((col, idx) => (
                <Text
                  key={idx}
                  style={{ flex: 1, color: C.cyan, fontFamily: F.semibold, fontSize: 11 }}
                  numberOfLines={1}
                >
                  {col.toUpperCase()}
                </Text>
              ))}
            </View>
          ) : null}

          {visibleRows.map((row) => (
            <View
              key={row.id}
              style={{
                paddingVertical: 6,
                borderBottomWidth: 1,
                borderBottomColor: C.line,
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {row.cells.map((cell, ci) => (
                  <Text key={ci} style={[S.body, { flex: 1, fontSize: 13 }]} selectable>
                    {cell}
                  </Text>
                ))}
                {row.badge ? <Pill text={row.badge} color={C.cyan} /> : null}
              </View>
              {row.actions?.length && onAction ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {row.actions.map((act, ai) => (
                    <Btn
                      key={ai}
                      title={act.label}
                      kind="ghost"
                      onPress={() => onAction(act)}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ))}

          {card.sections?.map((sec, si) => (
            <View key={si} style={{ gap: 4 }}>
              <Text style={{ color: C.cyan, fontFamily: F.semibold, fontSize: 12 }}>{sec.heading}</Text>
              {sec.items.map((it, ii) => (
                <Text key={ii} style={[S.body, { fontSize: 13 }]} selectable>• {it}</Text>
              ))}
            </View>
          ))}

          {card.actions?.length && onAction ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
              {card.actions.map((act, ai) => (
                <Btn key={ai} title={act.label} kind="ghost" onPress={() => onAction(act)} />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </Glass>
  );
}
